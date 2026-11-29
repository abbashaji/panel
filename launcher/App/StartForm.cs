using System.ComponentModel;
using System.Drawing;
using System.Windows.Forms;
using BlueprintLauncher.Core;

namespace BlueprintLauncher.App;

/// <summary>Confirm window for 'start'. Nothing runs until the person clicks the button; the prompt is never sent.</summary>
internal sealed class StartForm : Form
{
    private const int Pad = 32;
    private const int ContentWidth = 716;

    private readonly ParseResult _req;
    private readonly bool _steward;
    private readonly string _settingsPath;
    private readonly LauncherSettings _settings;
    private readonly Label _footer;
    private readonly CheckBox? _autoSend;
    private readonly CheckBox? _allow;
    private readonly PromptEditor _editor;
    private readonly string _standardText;
    private string _savedTemplate = "";
    private bool _hasProfiles;
    private readonly CellRecords _records;
    private readonly FlowLayoutPanel _cards = new() { BackColor = Theme.Window, AutoScroll = true, WrapContents = true, FlowDirection = FlowDirection.LeftToRight };
    private readonly ToolTip _tip = new();
    private readonly AccentButton _confirm = new() { Text = "Open chat with this prompt" };
    private readonly SecondaryButton _cancel = new() { Text = "Cancel", DialogResult = DialogResult.Cancel };

    public StartForm(ParseResult req, CellRecords records)
    {
        _req = req;
        _records = records;
        _steward = req.Kind == CommandKind.Steward;
        _settingsPath = LauncherSettings.DefaultPath(Program.LocalAppData);
        _settings = LauncherSettings.Load(_settingsPath);

        Text = "Blueprint Launcher \u00B7 local window on your PC";
        BackColor = Theme.Window;
        ForeColor = Theme.Text;
        DoubleBuffered = true;
        FormBorderStyle = FormBorderStyle.FixedDialog;
        MaximizeBox = false;
        MinimizeBox = false;
        StartPosition = FormStartPosition.CenterScreen;
        ClientSize = new Size(780, _steward ? 626 : 666);
        CancelButton = _cancel;

        var idFont = Theme.Mono(13, FontStyle.Bold);
        var idWidth = TextRenderer.MeasureText(req.Cell, idFont, Size.Empty, TextFormatFlags.NoPadding).Width + 14;
        if (!_steward) Controls.Add(Labels.Create(req.Cell, idFont, Theme.Ready, Pad, 32, idWidth, 20));
        var pill = new PillLabel { Text = "Ready", Accent = Theme.Ready, Location = new Point(Pad + idWidth, 30) };
        if (!_steward) Controls.Add(pill);

        Controls.Add(Labels.Create(_steward ? "Start the Steward" : "Start " + req.Cell, Theme.Ui(22, FontStyle.Bold), Theme.Text, Pad, 64, ContentWidth, 32));
        Controls.Add(Labels.Create(_steward ? req.Repo : req.Repo + " \u00B7 reserved for you for 3 minutes", Theme.Ui(13), Theme.Muted, Pad, 100, ContentWidth, 20));

        Controls.Add(new StepCaption { Number = 1, Text = "OPEN IN WHICH BROWSER PROFILE?", Location = new Point(Pad, 142) });
        _cards.Bounds = new Rectangle(Pad, 176, ContentWidth, 172);
        var editList = ManageProfilesForm.CreateLink("Edit list...", new Rectangle(Pad + ContentWidth - 120, 140, 120, 22), ContentAlignment.MiddleRight);
        editList.Click += (_, _) => EditList();
        Controls.Add(editList);
        Controls.Add(_cards);

        Controls.Add(new StepCaption { Number = 2, Text = "PROMPT THAT WILL BE PRE-FILLED (YOU REVIEW IT)", Location = new Point(Pad, 364) });
        _standardText = _steward ? StewardPromptShown(req) : PromptBuilder.BuildPrompt(req.Repo, req.Cell);
        _savedTemplate = _steward ? "" : (_settings.PromptTemplateCell ?? "");
        _editor = new PromptEditor(!_steward) { Location = new Point(Pad, 398) };
        _editor.Value = DefaultText();
        _editor.SetUseAsDefault(_savedTemplate.Length > 0);
        Controls.Add(_editor);
        _editor.TextEdited += (_, _) => OnPromptEdited();
        _editor.ResetRequested += (_, _) => _editor.Value = DefaultText();
        _editor.UseAsDefaultChanged += (_, _) => OnUseAsDefaultChanged();

        var btnY = 566;
        {
            // The checkboxes sit above the footer so its text can point at them (cell and Steward windows alike).
            var y = 398 + _editor.Height + 12;
            var box = AutoSendOption.CreateCheckBox(_settings.AutoSend, new Rectangle(Pad, y, ContentWidth, 26));
            _autoSend = box;
            Controls.Add(box);
            y += 30;
            if (AutoSendOption.NeedsAllowBox(_settings, req.Repo))
            {
                _allow = AutoSendOption.CreateAllowCheckBox(req.Repo, new Rectangle(Pad, y, ContentWidth, 26));
                Controls.Add(_allow);
                y += 30;
            }
            _footer = Labels.Create(CurrentFooter(), Theme.Ui(12.5f), Theme.Done, Pad, y + 2, ContentWidth, 56);
            Controls.Add(_footer);
            box.CheckedChanged += (_, _) =>
            {
                _footer.Text = CurrentFooter();
                AutoSendOption.SaveQuietly(_settingsPath, box.Checked);
            };
            if (_allow is not null) _allow.CheckedChanged += (_, _) => _footer.Text = CurrentFooter();
            btnY = y + 2 + 56 + 10;
            ClientSize = new Size(780, btnY + 44 + 16);
        }
        _confirm.Bounds = new Rectangle(Pad + ContentWidth - 260, btnY, 260, 44);
        _cancel.Bounds = new Rectangle(_confirm.Left - 12 - 120, btnY, 120, 44);
        Controls.Add(_cancel);
        Controls.Add(_confirm);

        if (_steward) _confirm.Text = "Open Steward chat";
        LoadProfiles();
        RefreshValidity();
        _confirm.Click += (_, _) => Confirm();
    }

    /// <summary>Steward prompt for the review box; the code is shown masked (first 4 characters, then dots).</summary>
    private static string StewardPromptShown(ParseResult req)
    {
        if (req.Code.Length == 0) return PromptBuilder.BuildStewardPrompt(req.Repo);
        return PromptBuilder.BuildStewardPrompt(req.Repo, req.Code)
            .Replace("code=" + req.Code, "code=" + PromptBuilder.MaskCode(req.Code));
    }

    private static string StewardFooter(ParseResult req)
    {
        const string common = "Works offline. Reads only profile names and colors from your browsers. Sends nothing anywhere. ";
        return req.Code.Length > 0
            ? common + "No admin key is needed: the one-time code expires in 10 minutes."
            : common + "You type the admin key yourself in the chat; it never passes through the launcher.";
    }

    private string CellFooter()
        => "Works offline. Reads only profile names and colors from your browsers. Sends nothing anywhere. "
           + CellFooterTail();

    private const string OfflineText = "Works offline. Reads only profile names and colors from your browsers. Sends nothing anywhere. ";
    private const string EditedUserscriptNote = "Edited prompts are not auto-sent by the helper script; press Send yourself.";

    /// <summary>Footer for the current mode. The Steward without a code keeps today's footer.</summary>
    private string CurrentFooter()
    {
        if (!_steward) return CellFooter();
        if (_req.Code.Length == 0) return StewardFooter(_req);
        return OfflineText + AutoSendOption.StewardFooterText(_autoSend?.Checked ?? _settings.AutoSend, _settings, _req.Repo, _allow?.Checked == true);
    }

    /// <summary>The userscript helper marks only the standard prompt; an edited one is opened pre-filled and not marked.</summary>
    private string CellFooterTail()
    {
        var on = _autoSend?.Checked ?? _settings.AutoSend;
        if (on && !AutoSendOption.IsNative(_settings) && !SameText(_editor.Value, _standardText))
            return EditedUserscriptNote;
        return AutoSendOption.FooterText(on, _settings, _req.Repo, _allow?.Checked == true);
    }

    private static bool SameText(string a, string b)
        => string.Equals(PromptEditor.Lf(a).TrimEnd(), PromptEditor.Lf(b).TrimEnd(), StringComparison.Ordinal);

    /// <summary>The saved default (expanded for this repo and cell), else the standard prompt.</summary>
    private string DefaultText()
    {
        if (_savedTemplate.Length == 0) return _standardText;
        try
        {
            return PromptBuilder.ExpandTemplate(PromptKind.Cell, _savedTemplate, _req.Repo, _req.Cell, null);
        }
        catch (ArgumentException)
        {
            return _standardText;
        }
    }

    /// <summary>Puts {repo} and {cell} back in place of this window's repo and cell.</summary>
    private string ToTemplate(string text)
    {
        var t = text;
        if (_req.Repo.Length > 0) t = t.Replace(_req.Repo, "{repo}");
        if (_req.Cell.Length > 0) t = t.Replace(_req.Cell, "{cell}");
        return t;
    }

    private void SaveTemplateQuietly(string template)
    {
        try
        {
            var settings = LauncherSettings.Load(_settingsPath);
            settings.PromptTemplateCell = template;
            settings.Save(_settingsPath);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or ArgumentException)
        {
        }
    }

    private void OnPromptEdited()
    {
        _editor.ShowDefaultReason(null);
        if (_editor.HasDefaultOption)
            _editor.SetUseAsDefault(_savedTemplate.Length > 0 && SameText(_editor.Value, DefaultText()));
        _footer.Text = CurrentFooter();
        RefreshValidity();
    }

    /// <summary>Cell mode only. Ticking saves the text as a template; unticking clears the saved default.</summary>
    private void OnUseAsDefaultChanged()
    {
        if (_steward) return;
        if (!_editor.UseAsDefault)
        {
            _savedTemplate = "";
            SaveTemplateQuietly("");
            _editor.ShowDefaultReason(null);
            return;
        }
        var template = ToTemplate(_editor.Value);
        if (!LauncherSettings.ValidTemplate(PromptKind.Cell, template, out var reason))
        {
            _editor.SetUseAsDefault(false);
            _editor.ShowDefaultReason(reason ?? "This text cannot be saved as a default.");
            return;
        }
        _savedTemplate = template;
        SaveTemplateQuietly(template);
        _editor.ShowDefaultReason(null);
    }

    /// <summary>The text to send (the Steward code unmasked) and whether it may be sent.</summary>
    private bool TryGetPrompt(out string text, out string? reason)
    {
        text = _editor.Value;
        reason = null;
        if (_steward && _req.Code.Length > 0)
        {
            if (!text.Contains(PromptBuilder.MaskCode(_req.Code), StringComparison.Ordinal))
            {
                reason = "The prompt must keep the one-time code.";
                return false;
            }
            text = PromptBuilder.UnmaskCode(text, _req.Code);
        }
        return PromptPolicy.IsSendable(_steward ? PromptKind.Steward : PromptKind.Cell, _req.Repo, _req.Cell, text, out reason);
    }

    private void RefreshValidity()
    {
        var ok = TryGetPrompt(out _, out var reason);
        _editor.SetWarning(ok ? null : reason);
        _confirm.Enabled = _hasProfiles && ok;
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        Theme.DarkTitleBar(Handle);
    }

    /// <summary>Opens the list editor and reloads the tiles, keeping the selection where possible.</summary>
    private void EditList()
    {
        using (var form = new ManageProfilesForm()) form.ShowDialog(this);
        LoadProfiles();
        RefreshValidity();
    }

    private void LoadProfiles()
    {
        _hasProfiles = false;
        var keep = _cards.Controls.OfType<ProfileTile>().Where(t => t.Selected).Select(t => t.Tag).OfType<Profile>().ToList();
        foreach (var stale in _cards.Controls.Cast<Control>().ToList())
        {
            _cards.Controls.Remove(stale);
            stale.Dispose();
        }
        var last = Program.LoadLastChoice();
        if (keep.Count > 0) last = (keep[0].Browser, keep[0].Folder);
        var list = Program.LoadProfileChoices().ToList();
        if (list.Count == 0)
        {
            _confirm.Enabled = false;
            _cards.Controls.Add(Labels.Create("No profile in your list. Click Edit list...", Theme.Ui(13.5f), Theme.Muted, 0, 12, ContentWidth, 24));
            return;
        }

        _hasProfiles = true;
        ProfileTile? pick = null;
        ProfileTile? first = null;
        foreach (var p in list)
        {
            var tile = new ProfileTile
            {
                Text = p.Name,
                Tag = p,
                BrowserIcon = BrowserIcons.Get(p.Browser),
                ThemeColor = ParseColor(p.ThemeColor),
                AvatarFile = p.AvatarFile?.ToString(),
                Margin = new Padding(0, 0, 8, 8),
            };
            _tip.SetToolTip(tile, Program.DisplayBrowser(p.Browser));
            _cards.Controls.Add(tile);
            first ??= tile;
            if (last is { } l && l.Browser == p.Browser && l.Folder == p.Folder) pick = tile;
        }
        (pick ?? first)!.Selected = true;
    }

    /// <summary>Profile theme color as a Color, or null (neutral grey). Accepts #RRGGBB text or a packed ARGB number.</summary>
    private static Color? ParseColor(object? value)
    {
        try
        {
            switch (value)
            {
                case null:
                    return null;
                case Color c:
                    return c;
                case string s when s.Length > 0:
                    return ColorTranslator.FromHtml(s.StartsWith('#') ? s : "#" + s);
                case int i:
                    return Color.FromArgb(255, Color.FromArgb(i));
                case uint u:
                    return Color.FromArgb(255, Color.FromArgb(unchecked((int)u)));
                case long l:
                    return Color.FromArgb(255, Color.FromArgb(unchecked((int)l)));
                default:
                    return null;
            }
        }
        catch (Exception e) when (e is ArgumentException or FormatException)
        {
            return null;
        }
    }

    private async void Confirm()
    {
        var card = _cards.Controls.OfType<ProfileTile>().FirstOrDefault(c => c.Selected);
        if (card?.Tag is not Profile p) return;
        var exe = Program.FindBrowser(p.Browser);
        if (exe is null)
        {
            MessageBox.Show("The browser was not found.", Text, MessageBoxButtons.OK, MessageBoxIcon.Error);
            return;
        }
        if (!TryGetPrompt(out var text, out _)) return;
        var auto = _autoSend?.Checked == true;
        if (AutoSendOption.UseNative(_settings, _req.Repo, auto, _allow?.Checked == true))
        {
            await RunNativeAsync(p, exe, text);
            return;
        }
        try
        {
            string? markError = null;
            string url;
            if (_steward || !SameText(text, _standardText))
            {
                // A Steward or edited prompt is opened pre-filled and never marked for the helper script.
                url = PromptBuilder.BuildUrlFromText(text);
            }
            else
            {
                url = PromptBuilder.BuildUrl(_req.Repo, _req.Cell);
                // The marker is only for the legacy userscript engine.
                var marker = auto && !AutoSendOption.IsNative(_settings);
                url = AutoSendOption.Apply(url, marker, out markError);
            }
            var cmd = LaunchCommand.Build(exe, p.Browser, p.Folder, url);
            if (!_steward) _records.Upsert(_req.Repo, _req.Cell, p.Browser, p.Folder, p.Name);
            Program.SaveLastChoice(p.Browser, p.Folder);
            Program.Run(cmd);
            if (markError is not null)
                MessageBox.Show("The chat was opened without auto-send: " + markError, Text, MessageBoxButtons.OK, MessageBoxIcon.Warning);
            Close();
        }
        catch (Exception e) when (e is ArgumentException or IOException or UnauthorizedAccessException or Win32Exception)
        {
            MessageBox.Show("Could not start the browser: " + e.Message, Text, MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }

    /// <summary>Built-in auto-send for one cell: the record first, then the allowance, then one SendJob with this window hidden. The status window reports the outcome.</summary>
    private async Task RunNativeAsync(Profile p, string exe, string text)
    {
        try
        {
            if (!_steward) _records.Upsert(_req.Repo, _req.Cell, p.Browser, p.Folder, p.Name);
            Program.SaveLastChoice(p.Browser, p.Folder);
        }
        catch (Exception e) when (e is ArgumentException or IOException or UnauthorizedAccessException)
        {
            MessageBox.Show("Could not start the browser: " + e.Message, Text, MessageBoxButtons.OK, MessageBoxIcon.Error);
            return;
        }
        var settings = AutoSendOption.AllowForRun(_settingsPath, _req.Repo);
        _confirm.Enabled = false;
        _cancel.Enabled = false;
        Hide();
        try
        {
            var job = _steward
                ? new SendJob(_req.Repo, _req.Cell, p.Browser, p.Folder, exe, Kind: PromptKind.Steward, PromptText: text)
                : new SendJob(_req.Repo, _req.Cell, p.Browser, p.Folder, exe, Kind: PromptKind.Cell, PromptText: SameText(text, _standardText) ? null : text);
            var jobs = new[] { job };
            await SendCoordinator.RunAsync(jobs, settings, Program.DataDirectory, default);
        }
        finally
        {
            Close();
        }
    }
}
