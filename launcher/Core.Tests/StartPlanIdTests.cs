using BlueprintLauncher.Core;
using Xunit;

namespace BlueprintLauncher.Core.Tests;

/// <summary>Plan ids (W-) start and open like cells; startmany and sync stay C only.</summary>
public class StartPlanIdTests
{
    private const string Repo = "abbashaji/panel";
    private const string Plan = "W-001";
    private const string Chat = "https://claude.ai/chat/123e4567-e89b-12d3-a456-426614174000";

    [Theory]
    [InlineData("blueprint://start?repo=abbashaji/panel&cell=W-001&who=Abbas")]
    [InlineData("blueprint://open?repo=abbashaji/panel&cell=W-001")]
    public void StartAndOpenAcceptPlanIds(string url)
    {
        var r = ProtocolParser.Parse(url);
        Assert.True(r.Ok, r.Reason);
        Assert.Equal(Plan, r.Cell);
    }

    [Theory]
    [InlineData("w-001")]
    [InlineData("X-001")]
    [InlineData("I-001")]
    [InlineData("CW-001")]
    [InlineData("W001")]
    [InlineData("W-01")]
    [InlineData("W-000001")]
    [InlineData("W-001x")]
    [InlineData("W-001\n")]
    public void OtherIdsStayRejected(string id)
    {
        Assert.False(ProtocolParser.IsValidStartId(id));
        var escaped = Uri.EscapeDataString(id);
        Assert.False(ProtocolParser.Parse("blueprint://start?repo=a/b&cell=" + escaped + "&who=x").Ok);
        Assert.False(ProtocolParser.Parse("blueprint://open?repo=a/b&cell=" + escaped).Ok);
        Assert.Throws<ArgumentException>(() => PromptBuilder.BuildPrompt(Repo, id));
    }

    [Theory]
    [InlineData("blueprint://sync?repo=a/b&merged=W-001")]
    [InlineData("blueprint://sync?repo=a/b&merged=C-001,W-001")]
    [InlineData("blueprint://startmany?repo=a/b&who=x&cells=W-001")]
    [InlineData("blueprint://startmany?repo=a/b&who=x&cells=C-001,W-001")]
    public void SyncAndStartManyStayCellOnly(string url)
    {
        Assert.False(ProtocolParser.Parse(url).Ok);
        Assert.False(ProtocolParser.IsValidCell(Plan));
    }

    [Fact]
    public void PromptIsBuiltMatchedMarkedAndSendable()
    {
        var prompt = PromptBuilder.BuildPrompt(Repo, Plan);
        Assert.Equal("Repo: abbashaji/panel\nFollow BLUEPRINT.md.\nCall next_cell with repo and cell_id=W-001 (reserved for me).\nDo only that cell. Begin your next message with the CLAIMED line.", prompt);
        Assert.True(PromptBuilder.TryMatchCellPrompt(prompt, out var repo, out var cell));
        Assert.Equal(Repo, repo);
        Assert.Equal(Plan, cell);
        var url = PromptBuilder.BuildUrl(Repo, Plan);
        Assert.Equal(url + PromptBuilder.AutoSendSuffix, PromptBuilder.WithAutoSend(url));
        Assert.True(PromptPolicy.IsSendable(PromptKind.Cell, Repo, Plan, prompt, out var reason), reason);
        Assert.Equal("W-001 in abbashaji/panel", PromptBuilder.ExpandTemplate(PromptKind.Cell, "{cell} in {repo}", Repo, Plan, null));
    }

    [Fact]
    public void LocalRecordKeepsPlanIdAndSyncLeavesIt()
    {
        using var t = new TempDir();
        var recs = new CellRecords(t.Dir);
        recs.Upsert(Repo, Plan, "chrome", "Default", "Me");
        Assert.True(recs.SetChatUrl(Repo, Plan, Chat));
        Assert.Equal(Chat, recs.Load()[CellRecords.Key(Repo, Plan)].ChatUrl);
        Assert.Equal(0, recs.Sync(Repo, new[] { Plan }));
        Assert.Single(recs.Load());
    }
}
