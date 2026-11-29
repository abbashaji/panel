using BlueprintLauncher.Core;

namespace BlueprintLauncher.Core.Tests;

public class AutoSendEngineTests : IDisposable
{
    private const string Repo = "abbashaji/panel";
    private const string Cell = "C-092";
    private static readonly string Prompt = PromptBuilder.BuildPrompt(Repo, Cell);

    private readonly string _dir = Path.Combine(Path.GetTempPath(), "autosend-engine-" + Guid.NewGuid().ToString("N"));

    public void Dispose()
    {
        try { if (Directory.Exists(_dir)) Directory.Delete(_dir, true); }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
    }

    /// <summary>Advances only when the engine asks for a delay, so no test waits for real time.</summary>
    private sealed class FakeClock : IAutoSendClock
    {
        public long NowMs { get; private set; }

        public Task DelayAsync(int ms, CancellationToken ct)
        {
            ct.ThrowIfCancellationRequested();
            NowMs += ms;
            return Task.CompletedTask;
        }
    }

    /// <summary>The script gets the fake time and the number of presses so far and returns the next snapshot.</summary>
    private sealed class FakeChatPage(FakeClock clock, Func<long, int, PageSnapshot> script) : IChatPage
    {
        public int ReadCount;
        public int PressCount;
        public readonly List<long> PressTimes = new();
        public readonly List<string> PressArgs = new();
        public bool PressResult = true;
        public bool ThrowOnPress;

        public PageSnapshot Read()
        {
            ReadCount++;
            return script(clock.NowMs, PressCount);
        }

        public bool PressSend(string expectedComposerText)
        {
            PressCount++;
            PressTimes.Add(clock.NowMs);
            PressArgs.Add(expectedComposerText);
            if (ThrowOnPress) throw new InvalidOperationException("press failed");
            return PressResult;
        }
    }

    private sealed class RecordingLog : IAutoSendLog
    {
        public readonly List<(string Decision, (string Key, string Value)[] Fields)> Entries = new();
        public void Write(string decision, params (string Key, string Value)[] fields) => Entries.Add((decision, fields));
    }

    private sealed class SyncProgress : IProgress<AutoSendProgress>
    {
        public readonly List<AutoSendProgress> Items = new();
        public Action<AutoSendProgress>? OnReport;

        public void Report(AutoSendProgress value)
        {
            Items.Add(value);
            OnReport?.Invoke(value);
        }
    }

    private sealed class Rig
    {
        public required AutoSendEngine Engine { get; init; }
        public required FakeClock Clock { get; init; }
        public required FakeChatPage Page { get; init; }
        public required AutoSendGuard Guard { get; init; }
        public required RecordingLog Log { get; init; }
    }

    private Rig Build(Func<long, int, PageSnapshot> script, bool allowed = true, AutoSendOptions? options = null)
    {
        var clock = new FakeClock();
        var page = new FakeChatPage(clock, script);
        var settings = new LauncherSettings();
        if (allowed) Assert.True(settings.AllowRepo(Repo));
        var guard = new AutoSendGuard(_dir);
        var log = new RecordingLog();
        return new Rig
        {
            Engine = new AutoSendEngine(page, clock, settings, guard, log, options),
            Clock = clock,
            Page = page,
            Guard = guard,
            Log = log,
        };
    }

    private static AutoSendRequest Req() => new(Repo, Cell, Prompt);

    private static PageSnapshot Ready(string? text = null, string window = "background")
        => new(true, true, true, text ?? Prompt, true, true, window, 120, 40, null);

    /// <summary>A snapshot whose first failing condition is the given reason; every later condition fails as well.</summary>
    private static PageSnapshot Failing(AutoSendReason reason) => reason switch
    {
        AutoSendReason.NoWindow => new PageSnapshot(false, false, false, null, false, false, "unknown", 0, 0, null),
        AutoSendReason.NoDocument => new PageSnapshot(true, false, false, null, false, false, "foreground", 4, 10, null),
        AutoSendReason.NoComposer => new PageSnapshot(true, true, false, null, false, false, "foreground", 64, 10, null),
        AutoSendReason.TextMismatch => new PageSnapshot(true, true, true, "something else", false, false, "foreground", 90, 10, null),
        AutoSendReason.SendNotFound => new PageSnapshot(true, true, true, Prompt, false, false, "foreground", 90, 10, null),
        AutoSendReason.SendDisabled => new PageSnapshot(true, true, true, Prompt, true, false, "foreground", 90, 10, null),
        _ => throw new ArgumentOutOfRangeException(nameof(reason)),
    };

    private static void AssertPressedAtMostOnce(Rig rig) => Assert.True(rig.Page.PressCount <= 1);

    [Fact]
    public async Task Happy_path_presses_once_at_ready_plus_stable_plus_countdown()
    {
        var rig = Build((t, p) => p > 0 ? Ready("") : Ready());
        var progress = new SyncProgress();

        var result = await rig.Engine.RunAsync(Req(), progress, CancellationToken.None);

        Assert.Equal(AutoSendOutcome.Sent, result.Outcome);
        Assert.Equal(AutoSendReason.None, result.Reason);
        Assert.Equal("background", result.WindowStateAtSend);
        Assert.Equal(1, rig.Page.PressCount);
        Assert.Equal(Prompt, rig.Page.PressArgs[0]);
        // ready at 0, stable seen at the first poll at or after 800 ms (1000), then 3000 ms of countdown
        Assert.InRange(rig.Page.PressTimes[0], 800 + 3000, 800 + 3000 + 250);
        Assert.True(result.ElapsedMs >= rig.Page.PressTimes[0]);
        Assert.Equal(new[] { "waiting", "countdown", "sending", "confirming" }, progress.Items.Select(i => i.Phase).Distinct().ToArray());
        Assert.Equal(new[] { 3, 2, 1 }, progress.Items.Where(i => i.Phase == "countdown").Select(i => i.SecondsLeft).ToArray());
    }

    [Fact]
    public async Task Whitespace_in_the_composer_does_not_matter()
    {
        var spaced = Prompt.Replace("\n", "  \r\n ") + "  ";
        var rig = Build((t, p) => p > 0 ? Ready("") : Ready(spaced));

        var result = await rig.Engine.RunAsync(Req(), null, CancellationToken.None);

        Assert.Equal(AutoSendOutcome.Sent, result.Outcome);
        Assert.Equal(1, rig.Page.PressCount);
    }

    [Fact]
    public async Task One_sample_dip_restarts_the_stability_timer()
    {
        var rig = Build((t, p) =>
            p > 0 ? Ready("") :
            t == 500 ? Ready() with { SendEnabled = false } :
            Ready());

        var result = await rig.Engine.RunAsync(Req(), null, CancellationToken.None);

        Assert.Equal(AutoSendOutcome.Sent, result.Outcome);
        Assert.Equal(1, rig.Page.PressCount);
        // ready again from 750: stable at 1750, countdown ends at 4750 (without the dip it would be 4000)
        Assert.InRange(rig.Page.PressTimes[0], 750 + 800 + 3000, 750 + 800 + 3000 + 250);
        Assert.True(rig.Page.PressTimes[0] > 4000);
    }

    [Theory]
    [InlineData(AutoSendReason.NoWindow)]
    [InlineData(AutoSendReason.NoDocument)]
    [InlineData(AutoSendReason.NoComposer)]
    [InlineData(AutoSendReason.TextMismatch)]
    [InlineData(AutoSendReason.SendNotFound)]
    [InlineData(AutoSendReason.SendDisabled)]
    public async Task Timeout_reports_the_reason_that_failed(AutoSendReason reason)
    {
        var snap = Failing(reason);
        var rig = Build((t, p) => snap);

        var result = await rig.Engine.RunAsync(Req(), null, CancellationToken.None);

        Assert.Equal(AutoSendOutcome.NotSent, result.Outcome);
        Assert.Equal(reason, result.Reason);
        Assert.Equal(snap.WindowState, result.WindowStateAtSend);
        Assert.InRange(result.ElapsedMs, 60000, 60250);
        Assert.Equal(0, rig.Page.PressCount);
    }

    [Fact]
    public async Task Timeout_reports_the_reason_that_failed_last()
    {
        var rig = Build((t, p) => t < 30000 ? Failing(AutoSendReason.NoWindow) : Failing(AutoSendReason.SendDisabled));

        var result = await rig.Engine.RunAsync(Req(), null, CancellationToken.None);

        Assert.Equal(AutoSendOutcome.NotSent, result.Outcome);
        Assert.Equal(AutoSendReason.SendDisabled, result.Reason);
        Assert.Equal(0, rig.Page.PressCount);
    }

    [Fact]
    public async Task A_read_that_throws_counts_as_no_window()
    {
        var rig = Build((t, p) => throw new InvalidOperationException("boom"));

        var result = await rig.Engine.RunAsync(Req(), null, CancellationToken.None);

        Assert.Equal(AutoSendOutcome.NotSent, result.Outcome);
        Assert.Equal(AutoSendReason.NoWindow, result.Reason);
        Assert.Equal(0, rig.Page.PressCount);
    }

    [Fact]
    public async Task Repo_not_allowed_never_touches_the_page()
    {
        var rig = Build((t, p) => Ready(), allowed: false);

        var result = await rig.Engine.RunAsync(Req(), null, CancellationToken.None);

        Assert.Equal(AutoSendOutcome.NotSent, result.Outcome);
        Assert.Equal(AutoSendReason.RepoNotAllowed, result.Reason);
        Assert.Equal(0, rig.Page.ReadCount);
        Assert.Equal(0, rig.Page.PressCount);
    }

    [Fact]
    public async Task Rate_limited_never_touches_the_page()
    {
        var rig = Build((t, p) => Ready());
        for (var i = 0; i < AutoSendGuard.MaxSends; i++) rig.Guard.RecordSend();

        var result = await rig.Engine.RunAsync(Req(), null, CancellationToken.None);

        Assert.Equal(AutoSendOutcome.NotSent, result.Outcome);
        Assert.Equal(AutoSendReason.RateLimited, result.Reason);
        Assert.Equal(0, rig.Page.ReadCount);
        Assert.Equal(0, rig.Page.PressCount);
    }

    [Theory]
    [InlineData("junk")]
    [InlineData("other-cell")]
    [InlineData("steward")]
    public async Task Self_check_mismatch_never_touches_the_page(string kind)
    {
        var request = kind switch
        {
            "junk" => new AutoSendRequest(Repo, Cell, "hello"),
            "other-cell" => new AutoSendRequest(Repo, "C-093", Prompt),
            _ => new AutoSendRequest(Repo, Cell, PromptBuilder.BuildStewardPrompt(Repo)),
        };
        var rig = Build((t, p) => Ready());

        var result = await rig.Engine.RunAsync(request, null, CancellationToken.None);

        Assert.Equal(AutoSendOutcome.NotSent, result.Outcome);
        Assert.Equal(AutoSendReason.TextMismatch, result.Reason);
        Assert.Equal(0, rig.Page.ReadCount);
        Assert.Equal(0, rig.Page.PressCount);
    }

    private static AutoSendRequest StewardReq(string repo = Repo)
        => new(repo, string.Empty, PromptBuilder.BuildStewardPrompt(repo), PromptKind.Steward);

    [Fact]
    public async Task A_cell_request_for_another_repo_is_refused_before_the_page_is_read()
    {
        var rig = Build((t, p) => Ready());

        var result = await rig.Engine.RunAsync(new AutoSendRequest("someone/else", Cell, Prompt), null, CancellationToken.None);

        Assert.Equal(AutoSendOutcome.NotSent, result.Outcome);
        Assert.Equal(AutoSendReason.RepoNotAllowed, result.Reason);
        Assert.Equal(0, rig.Page.ReadCount);
        Assert.Equal(0, rig.Page.PressCount);
    }

    [Fact]
    public async Task A_steward_prompt_is_sent_once_for_an_allowed_repo()
    {
        var request = StewardReq();
        var rig = Build((t, p) => p > 0 ? Ready("") : Ready(request.ExpectedPrompt));

        var result = await rig.Engine.RunAsync(request, null, CancellationToken.None);

        Assert.Equal(AutoSendOutcome.Sent, result.Outcome);
        Assert.Equal(1, rig.Page.PressCount);
        Assert.Equal(request.ExpectedPrompt, rig.Page.PressArgs[0]);
    }

    [Fact]
    public async Task A_steward_prompt_for_another_repo_is_refused()
    {
        var request = StewardReq("someone/else");
        var rig = Build((t, p) => Ready(request.ExpectedPrompt));

        var result = await rig.Engine.RunAsync(request, null, CancellationToken.None);

        Assert.Equal(AutoSendOutcome.NotSent, result.Outcome);
        Assert.Equal(AutoSendReason.RepoNotAllowed, result.Reason);
        Assert.Equal(0, rig.Page.ReadCount);
        Assert.Equal(0, rig.Page.PressCount);
    }

    [Fact]
    public async Task An_edited_cell_prompt_that_keeps_the_cell_id_is_sent_once()
    {
        var edited = Prompt + "\nKeep the reply short.";
        var rig = Build((t, p) => p > 0 ? Ready("") : Ready(edited));

        var result = await rig.Engine.RunAsync(new AutoSendRequest(Repo, Cell, edited), null, CancellationToken.None);

        Assert.Equal(AutoSendOutcome.Sent, result.Outcome);
        Assert.Equal(1, rig.Page.PressCount);
        Assert.Equal(edited, rig.Page.PressArgs[0]);
    }

    [Fact]
    public async Task An_edited_prompt_without_the_cell_id_never_touches_the_page()
    {
        var edited = Prompt.Replace("cell_id=" + Cell, "any cell");
        var rig = Build((t, p) => Ready(edited));

        var result = await rig.Engine.RunAsync(new AutoSendRequest(Repo, Cell, edited), null, CancellationToken.None);

        Assert.Equal(AutoSendOutcome.NotSent, result.Outcome);
        Assert.Equal(AutoSendReason.TextMismatch, result.Reason);
        Assert.Equal(0, rig.Page.ReadCount);
        Assert.Equal(0, rig.Page.PressCount);
    }

    [Theory]
    [InlineData(PromptKind.Cell)]
    [InlineData(PromptKind.Steward)]
    public async Task A_page_text_other_than_the_approved_text_is_not_sent(PromptKind kind)
    {
        var request = kind == PromptKind.Cell ? new AutoSendRequest(Repo, Cell, Prompt + "\nApproved line.") : StewardReq();
        var other = request.ExpectedPrompt + "\nNot approved.";
        var rig = Build((t, p) => Ready(other));

        var result = await rig.Engine.RunAsync(request, null, CancellationToken.None);

        Assert.Equal(AutoSendOutcome.NotSent, result.Outcome);
        Assert.Equal(AutoSendReason.TextMismatch, result.Reason);
        Assert.Equal(0, rig.Page.PressCount);
    }

    [Fact]
    public async Task The_rate_cap_applies_to_the_steward()
    {
        var request = StewardReq();
        var rig = Build((t, p) => Ready(request.ExpectedPrompt));
        for (var i = 0; i < AutoSendGuard.MaxSends; i++) rig.Guard.RecordSend();

        var result = await rig.Engine.RunAsync(request, null, CancellationToken.None);

        Assert.Equal(AutoSendOutcome.NotSent, result.Outcome);
        Assert.Equal(AutoSendReason.RateLimited, result.Reason);
        Assert.Equal(0, rig.Page.ReadCount);
        Assert.Equal(0, rig.Page.PressCount);
    }

    [Fact]
    public async Task The_log_holds_no_steward_text_or_code()
    {
        const string text = "Call steward_next with repo, who and code=FAKE-ONE-TIME-CODE.";
        var rig = Build((t, p) => p > 0 ? Ready("") : Ready(text));

        await rig.Engine.RunAsync(new AutoSendRequest(Repo, string.Empty, text, PromptKind.Steward), null, CancellationToken.None);

        Assert.NotEmpty(rig.Log.Entries);
        foreach (var (_, fields) in rig.Log.Entries)
        {
            var all = string.Join(" ", fields.Select(f => f.Key + "=" + f.Value));
            foreach (var forbidden in new[] { "FAKE-ONE-TIME-CODE", "steward", "abbashaji" })
                Assert.DoesNotContain(forbidden, all, StringComparison.OrdinalIgnoreCase);
        }
    }

    [Fact]
    public async Task Cancel_during_the_countdown_never_presses()
    {
        var rig = Build((t, p) => Ready());
        using var cts = new CancellationTokenSource();
        var progress = new SyncProgress
        {
            OnReport = i => { if (i.Phase == "countdown" && i.SecondsLeft == 2) cts.Cancel(); },
        };

        var result = await rig.Engine.RunAsync(Req(), progress, cts.Token);

        Assert.Equal(AutoSendOutcome.Cancelled, result.Outcome);
        Assert.Equal(0, rig.Page.PressCount);
        Assert.True(rig.Guard.CanSend(out _));
    }

    [Fact]
    public async Task Cancel_while_waiting_never_presses()
    {
        var rig = Build((t, p) => Failing(AutoSendReason.SendDisabled));
        using var cts = new CancellationTokenSource();
        var progress = new SyncProgress { OnReport = i => { if (i.Phase == "waiting") cts.Cancel(); } };

        var result = await rig.Engine.RunAsync(Req(), progress, cts.Token);

        Assert.Equal(AutoSendOutcome.Cancelled, result.Outcome);
        Assert.Equal(0, rig.Page.PressCount);
    }

    [Fact]
    public async Task Cancel_after_the_press_is_ignored()
    {
        var rig = Build((t, p) => p > 0 ? Ready("") : Ready());
        using var cts = new CancellationTokenSource();
        var progress = new SyncProgress { OnReport = i => { if (i.Phase == "confirming") cts.Cancel(); } };

        var result = await rig.Engine.RunAsync(Req(), progress, cts.Token);

        Assert.Equal(AutoSendOutcome.Sent, result.Outcome);
        Assert.Equal(1, rig.Page.PressCount);
    }

    [Theory]
    [InlineData("disabled")]
    [InlineData("edited")]
    [InlineData("send-gone")]
    [InlineData("window")]
    public async Task Page_changed_after_the_countdown_does_not_press(string change)
    {
        PageSnapshot Changed() => change switch
        {
            "disabled" => Ready() with { SendEnabled = false },
            "edited" => Ready("Repo: x\nsomething else"),
            "send-gone" => Ready() with { SendFound = false, SendEnabled = false },
            _ => Failing(AutoSendReason.NoWindow),
        };
        // ready up to the end of the stability wait (1000 ms), changed for the read after the countdown
        var rig = Build((t, p) => t >= 1500 ? Changed() : Ready());

        var result = await rig.Engine.RunAsync(Req(), null, CancellationToken.None);

        Assert.Equal(AutoSendOutcome.NotSent, result.Outcome);
        Assert.Equal(AutoSendReason.PageChanged, result.Reason);
        Assert.Equal(0, rig.Page.PressCount);
        Assert.True(rig.Guard.CanSend(out _));
    }

    [Fact]
    public async Task Refused_press_is_not_retried()
    {
        var rig = Build((t, p) => Ready());
        rig.Page.PressResult = false;

        var result = await rig.Engine.RunAsync(Req(), null, CancellationToken.None);

        Assert.Equal(AutoSendOutcome.NotSent, result.Outcome);
        Assert.Equal(AutoSendReason.Refused, result.Reason);
        Assert.Equal(1, rig.Page.PressCount);
    }

    [Fact]
    public async Task A_press_that_throws_is_refused_and_not_retried()
    {
        var rig = Build((t, p) => Ready());
        rig.Page.ThrowOnPress = true;

        var result = await rig.Engine.RunAsync(Req(), null, CancellationToken.None);

        Assert.Equal(AutoSendOutcome.NotSent, result.Outcome);
        Assert.Equal(AutoSendReason.Refused, result.Reason);
        Assert.Equal(1, rig.Page.PressCount);
    }

    [Fact]
    public async Task The_send_is_recorded_for_the_rate_cap()
    {
        var rig = Build((t, p) => p > 0 ? Ready("") : Ready());
        for (var i = 0; i < AutoSendGuard.MaxSends - 1; i++) rig.Guard.RecordSend();
        Assert.True(rig.Guard.CanSend(out _));

        var result = await rig.Engine.RunAsync(Req(), null, CancellationToken.None);

        Assert.Equal(AutoSendOutcome.Sent, result.Outcome);
        Assert.False(rig.Guard.CanSend(out _));
    }

    [Fact]
    public async Task Not_confirmed_when_the_composer_text_stays()
    {
        var rig = Build((t, p) => Ready());

        var result = await rig.Engine.RunAsync(Req(), null, CancellationToken.None);

        Assert.Equal(AutoSendOutcome.NotConfirmed, result.Outcome);
        Assert.Equal(1, rig.Page.PressCount);
        Assert.InRange(result.ElapsedMs - rig.Page.PressTimes[0], 12000, 12250);
    }

    [Fact]
    public async Task Not_confirmed_when_the_window_disappears()
    {
        var rig = Build((t, p) => p > 0 ? Failing(AutoSendReason.NoWindow) : Ready());

        var result = await rig.Engine.RunAsync(Req(), null, CancellationToken.None);

        Assert.Equal(AutoSendOutcome.NotConfirmed, result.Outcome);
        Assert.Equal(1, rig.Page.PressCount);
        Assert.True(result.ElapsedMs - rig.Page.PressTimes[0] < 1000);
    }

    [Fact]
    public async Task Sent_when_the_send_button_is_gone_after_the_press()
    {
        var rig = Build((t, p) => p > 0 ? Ready() with { SendFound = false, SendEnabled = false } : Ready());

        var result = await rig.Engine.RunAsync(Req(), null, CancellationToken.None);

        Assert.Equal(AutoSendOutcome.Sent, result.Outcome);
        Assert.Equal(1, rig.Page.PressCount);
    }

    [Theory]
    [InlineData("sent")]
    [InlineData("timeout")]
    [InlineData("not-allowed")]
    public async Task The_log_holds_no_prompt_text_repo_or_cell(string scenario)
    {
        var rig = scenario switch
        {
            "sent" => Build((t, p) => p > 0 ? Ready("") : Ready()),
            "timeout" => Build((t, p) => Failing(AutoSendReason.TextMismatch)),
            _ => Build((t, p) => Ready(), allowed: false),
        };

        await rig.Engine.RunAsync(Req(), null, CancellationToken.None);

        Assert.NotEmpty(rig.Log.Entries);
        foreach (var (decision, fields) in rig.Log.Entries)
        {
            Assert.Equal("autosend", decision);
            Assert.Equal(new[] { "decision", "reason", "ms", "window" }, fields.Select(f => f.Key).ToArray());
            var all = decision + " " + string.Join(" ", fields.Select(f => f.Key + "=" + f.Value));
            foreach (var forbidden in new[] { "abbashaji", "panel", "C-092", "BLUEPRINT", "next_cell", "something else" })
                Assert.DoesNotContain(forbidden, all, StringComparison.OrdinalIgnoreCase);
        }
        AssertPressedAtMostOnce(rig);
    }

    [Fact]
    public async Task The_log_names_the_final_decision_and_reason()
    {
        var rig = Build((t, p) => p > 0 ? Ready("") : Ready());

        await rig.Engine.RunAsync(Req(), null, CancellationToken.None);

        var last = rig.Log.Entries[^1].Fields.ToDictionary(f => f.Key, f => f.Value);
        Assert.Equal("sent", last["decision"]);
        Assert.Equal("None", last["reason"]);
        Assert.Equal("background", last["window"]);
    }

    [Fact]
    public async Task A_page_that_flaps_is_pressed_at_most_once()
    {
        var rig = Build((t, p) => (t / 250) % 2 == 0 ? Ready() : Ready() with { SendEnabled = false });

        var result = await rig.Engine.RunAsync(Req(), null, CancellationToken.None);

        Assert.Equal(AutoSendOutcome.NotSent, result.Outcome);
        Assert.Equal(AutoSendReason.SendDisabled, result.Reason);
        AssertPressedAtMostOnce(rig);
        Assert.Equal(0, rig.Page.PressCount);
    }
}
