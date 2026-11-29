using System.ComponentModel;
using System.Drawing;
using System.Windows.Forms;
using BlueprintLauncher.Core;

namespace BlueprintLauncher.App;

/// <summary>Confirm window for 'start many'. Nothing runs until the person clicks the button; no prompt is sent.</summary>
internal sealed class StartManyForm : Form
{
    private const int Pad = 32;
    private const int ContentWidth = 716;
    private const int LaunchDelayMs = 1500;

    private readonly ParseResult _req;
    private readonly CellRecords _records;
    private readonly IReadOnlyList<string> _cells;
    private readonly string _settingsPath;
    private readonly Label _footer;
    private readonly CheckBox _autoSend;
    private readonly CheckBox? _allow;
    private readonly LauncherSettings _settings;
    private readonly PromptEditor _editor;
    private readonly Label _hint;
    private readonly Label _preview;
    private string _savedTemplate = "";
    private bool _valid;
    private const string StandardTemplate = "Repo: {repo}\nFollow BLUEPRINT.md.\nCall next_cell with repo and cell_id={cell} (reserved for me).\nDo only that cell. Begin your next message with the CLAIMED line.";
    private readonly FlowLayoutPanel _cards = new() { BackColor = Theme.Window, AutoScroll = true, WrapContents = true, FlowDirection = FlowDirection.LeftToRight };
    private readonly ToolTip _tip = new();
    private readonly Label _counter;
    private readonly Label _skipped;
    private readonly AccentButton _confirm = new();
    private readonly SecondaryButton _cancel = new() { Text = "Cancel", DialogResult = DialogResult.Cancel };

    public StartManyForm(ParseResult req, CellRecords records)
    {
        _req = req;
        _records = records;
        _cells = req.Cells.ToList();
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
        ClientSize = new Size(780, 666);
        CancelButton = _cancel;

        Controls.Add(Labels.Create("Start " + _cells.Count + " cells", Theme.Ui(22, FontStyle.Bold), Theme.Text, Pad, 32, ContentWidth, 32));
        Controls.Add(Labels.Create(req.Repo + " \u00B7 reserved for you for 3 minutes", Theme.Ui(13), Theme.Muted, Pad, 68, ContentWidth, 20));

        var chips = new FlowLayoutPanel { BackColor = Theme.Window, AutoScroll = true, WrapContents = true, Bounds = new Rectangle(Pad, 98, ContentWidth, 56) };
        foreach (var id in _cells)
            chips.Controls.Add(new PillLabel { Text = id, Accent = Theme.Ready, Margin = new Padding(0, 0, 8, 6) });
        Controls.Add(chips);

        Controls.Add(new StepCaption { Number = 1, Text = "CHOOSE BROWSER PROFILES (ONE CELL EACH, IN ORDER)", Location = new Point(Pad, 168) });
        _cards.Bounds = new Rectangle(Pad, 202, ContentWidth, 172);
        var editList = ManageProfilesForm.CreateLink("Edit list...", new Rectangle(Pad + ContentWidth - 120, 166, 120, 22), ContentAlignment.MiddleRight);
        editList.Click += (_, _) => EditList();
        Controls.Add(editList);
        Controls.Add(_cards);

        _counter = Labels.Create("", Theme.Ui(13.5f, FontStyle.Bold), Theme.Text, Pad, 386, ContentWidth, 22);
        _skipped = Labels.Create("", Theme.Ui(12.5f), Theme.Muted, Pad, 412, ContentWidth, 40);
        Controls.Add(_counter);
        Controls.Add(_skipped);
        Controls.Add(new StepCaption { Number = 2, Text = "PROMPT FOR EVERY CELL (YOU REVIEW IT)", Location = new Point(Pad, 462) });
        _savedTemplate = _settings.PromptTemplateCell ?? "";
        _editor = new PromptEditor(true) { Location = new Point(Pad, 496) };
        _editor.Value = DefaultText();
        _editor.SetUseAsDefault(_savedTemplate.Length > 0);
        Controls.Add(_editor);
        var ey = 496 + _editor.Height + 4;
        _hint = Labels.Create("Applies to every cell. {cell} is replaced by each cell id.", Theme.Ui(12.5f), Theme.Muted, Pad, ey, ContentWidth, 20);
        _preview = Labels.Create("", Theme.Ui(12f), Theme.Muted, Pad, ey + 24, ContentWidth, 76);
        Controls.Add(_hint);
        Controls.Add(_preview);
        // The checkboxes sit above the footer so its text can point at them.
        var y = ey + 24 + 76 + 8;
        _autoSend = AutoSendOption.CreateCheckBox(_settings.AutoSend, new Rectangle(Pad, y, ContentWidth, 26));
        Controls.Add(_autoSend);
        y += 30;
        if (AutoSendOption.NeedsAllowBox(_settings, req.Repo))
        {
            _allow = AutoSendOption.CreateAllowCheckBox(req.Repo, new Rectangle(Pad, y, ContentWidth, 26));
            Controls.Add(_allow);
            y += 30;
        }
        _footer = Labels.Create(FooterText(), Theme.Ui(12.5f), Theme.Done, Pad, y + 2, ContentWidth, 56);
        Controls.Add(_footer);
        _autoSend.CheckedChanged += (_, _) =>
        {
            _footer.Text = FooterText();
            AutoSendOption.SaveQuietly(_settingsPath, _autoSend.Checked);
        };
        if (_allow is not null) _allow.CheckedChanged += (_, _) => _footer.Text = FooterText();
        _editor.TextEdited += (_, _) => OnPromptEdited();
        _editor.ResetRequested += (_, _) =>
        {
            _editor.Value = DefaultText();
            OnPromptEdited();
        };
        _editor.UseAsDefaultChanged += (_, _) => OnUseAsDefaultChanged();

        var btnY = y + 2 + 56 + 10;
        ClientSize = new Size(780, btnY + 44 + 16);
        _confirm.Bounds = new Rectangle(Pad + ContentWidth - 260, btnY, 260, 44);
        _cancel.Bounds = new Rectangle(_confirm.Left - 12 - 120, btnY, 120, 44);
        Controls.Add(_cancel);
        Controls.Add(_confirm);

        LoadProfiles();
        RefreshValidity();
        _confirm.Click += (_, _) => Confirm();
    }

    private string FooterTextBase()
        => "Works offline. Reads only profile names and colors from your browsers. Sends nothing anywhere. "
           + AutoSendOption.FooterText(_autoSend.Checked, _settings, _req.Repo, _allow?.Checked == true);

    private string FooterText()
    {
        var on = _autoSend.Checked;
        if (on && !AutoSendOption.IsNative(_settings) && IsEdited())
            return "Works offline. Reads only profile names and colors from your browsers. Sends nothing anywhere. Edited prompts are not auto-sent by the helper script; press Send yourself.";
        return FooterTextBase();
    }

    private static bool SameText(string a, string b)
        => string.Equals(PromptEditor.Lf(a).TrimEnd(), PromptEditor.Lf(b).TrimEnd(), StringComparison.Ordinal);

    /// <summary>True when the template differs from the standard prompt.</summary>
    private bool IsEdited() => !SameText(_editor.Value, StandardTemplate);

    /// <summary>The prompt for one cell: the template with {repo} and {cell} filled in.</summary>
    private string ExpandFor(string cell)
        => PromptBuilder.ExpandTemplate(PromptKind.Cell, _editor.Value, _req.Repo, cell, null);

    /// <summary>The saved default template if it is valid, else the standard template.</summary>
    private string DefaultText()
        => _savedTemplate.Length > 0 && LauncherSettings.ValidTemplate(PromptKind.Cell, _savedTemplate, out _) ? _savedTemplate : StandardTemplate;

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
        _editor.SetUseAsDefault(_savedTemplate.Length > 0 && SameText(_editor.Value, _savedTemplate));
        _footer.Text = FooterText();
        RefreshValidity();
    }

    /// <summary>Ticking saves the template as the default; unticking clears the saved default.</summary>
    private void OnUseAsDefaultChanged()
    {
        if (!_editor.UseAsDefault)
        {
            _savedTemplate = "";
            SaveTemplateQuietly("");
            _editor.ShowDefaultReason(null);
            return;
        }
        var template = _editor.Value;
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

    /// <summary>Checks the template and the expanded prompt of every cell; the warning names the first failing cell. Updates the preview and the Open button.</summary>
    private void RefreshValidity()
    {
        string? warning = null;
        var preview = "";
        if (!LauncherSettings.ValidTemplate(PromptKind.Cell, _editor.Value, out var reason))
            warning = reason ?? "This prompt cannot be sent.";
        else
        {
            foreach (var cell in _cells)
            {
                try
                {
                    var text = ExpandFor(cell);
                    if (!PromptPolicy.IsSendable(PromptKind.Cell, _req.Repo, cell, text, out var why))
                    {
                        warning = cell + ": " + (why ?? "This prompt cannot be sent.");
                        break;
                    }
                    if (preview.Length == 0) preview = text;
                }
                catch (ArgumentException e)
                {
                    warning = cell + ": " + e.Message;
                    break;
                }
            }
        }
        _valid = warning is null;
        _editor.SetWarning(warning);
        _preview.Text = _valid && _cells.Count > 0 ? "Preview for " + _cells[0] + ":\n" + preview : "";
        UpdateState();
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        Theme.DarkTitleBar(Handle);
    }

    /// <summary>Cell i goes to item i. Stops at the shorter list.</summary>
    internal static IReadOnlyList<(string Cell, T Item)> Pair<T>(IReadOnlyList<string> cells, IReadOnlyList<T> chosen)
    {
        var n = Math.Min(cells.Count, chosen.Count);
        var list = new List<(string, T)>(n);
        for (var i = 0; i < n; i++) list.Add((cells[i], chosen[i]));
        return list;
    }

    /// <summary>The cells that get no profile when k profiles are chosen.</summary>
    internal static IReadOnlyList<string> Unstarted(IReadOnlyList<string> cells, int k)
        => cells.Skip(Math.Max(0, k)).ToList();

    internal static string UnstartedText(IReadOnlyList<string> rest)
        => rest.Count == 0 ? "" : string.Join(", ", rest) + (rest.Count == 1 ? " stays" : " stay") + " reserved for 3 minutes";

    private List<ProfileTile> Chosen()
        => _cards.Controls.OfType<ProfileTile>().Where(t => t.Selected).OrderBy(t => t.Top).ThenBy(t => t.Left).ToList();

    private void UpdateState()
    {
        var k = Chosen().Count;
        _counter.Text = k + " of " + _cells.Count + " selected";
        _skipped.Text = k >= 1 && k < _cells.Count ? UnstartedText(Unstarted(_cells, k)) : "";
        _confirm.Text = "Open " + k + (k == 1 ? " chat" : " chats");
        _confirm.Enabled = k >= 1 && k <= _cells.Count && _valid;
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
        var keep = _cards.Controls.OfType<ProfileTile>().Where(t => t.Selected).Select(t => t.Tag).OfType<Profile>().ToList();
        var keptAny = false;
        foreach (var stale in _cards.Controls.Cast<Control>().ToList())
        {
            _cards.Controls.Remove(stale);
            stale.Dispose();
        }
        var last = Program.LoadLastChoice();
        var list = Program.LoadProfileChoices().ToList();
        if (list.Count == 0)
        {
            _cards.Controls.Add(Labels.Create("No profile in your list. Click Edit list...", Theme.Ui(13.5f), Theme.Muted, 0, 12, ContentWidth, 24));
            return;
        }

        ProfileTile? pick = null;
        ProfileTile? first = null;
        foreach (var p in list)
        {
            var tile = new ProfileTile
            {
                Text = p.Name,
                Tag = p,
                Multi = true,
                BrowserIcon = BrowserIcons.Get(p.Browser),
                ThemeColor = ParseColor(p.ThemeColor),
                AvatarFile = p.AvatarFile?.ToString(),
                Margin = new Padding(0, 0, 8, 8),
            };
            tile.SelectedChanged += (_, _) => UpdateState();
            _tip.SetToolTip(tile, Program.DisplayBrowser(p.Browser));
            _cards.Controls.Add(tile);
            first ??= tile;
            if (keep.Any(k => k.Browser == p.Browser && k.Folder == p.Folder))
            {
                tile.Selected = true;
                keptAny = true;
            }
            if (last is { } l && l.Browser == p.Browser && l.Folder == p.Folder) pick = tile;
        }
        if (!keptAny) (pick ?? first)!.Selected = true;
    }

    private static Color? ParseColor(object? value)
    {
        try
        {
            return value switch
            {
                Color c => c,
                string s when s.Length > 0 => ColorTranslator.FromHtml(s.StartsWith('#') ? s : "#" + s),
                int i => Color.FromArgb(255, Color.FromArgb(i)),
                uint u => Color.FromArgb(255, Color.FromArgb(unchecked((int)u))),
                long l => Color.FromArgb(255, Color.FromArgb(unchecked((int)l))),
                _ => null,
            };
        }
        catch (Exception e) when (e is ArgumentException or FormatException)
        {
            return null;
        }
    }

    private async void Confirm()
    {
        var profiles = Chosen().Select(t => t.Tag).OfType<Profile>().ToList();
        if (profiles.Count == 0 || !_valid) return;
        var pairs = Pair(_cells, profiles);
        _confirm.Enabled = false;
        _cancel.Enabled = false;
        if (AutoSendOption.UseNative(_settings, _req.Repo, _autoSend.Checked, _allow?.Checked == true))
        {
            await RunNativeAsync(pairs, profiles[0]);
            return;
        }
        // Userscript or no auto-send: launch as before, 1500 ms apart; the marker is only for the userscript engine.
        var userscript = _autoSend.Checked && !AutoSendOption.IsNative(_settings);
        var edited = IsEdited();
        // An edited template is opened pre-filled and never marked for the helper script.
        var marker = userscript && !edited;
        var noteEdited = userscript && edited;
        var errors = new List<string>();
        for (var i = 0; i < pairs.Count; i++)
        {
            if (i > 0) await Task.Delay(LaunchDelayMs);
            var (cell, p) = pairs[i];
            try
            {
                var exe = Program.FindBrowser(p.Browser);
                if (exe is null)
                {
                    errors.Add(cell + ": the browser was not found.");
                    continue;
                }
                string? markError = null;
                string url;
                if (edited) url = PromptBuilder.BuildUrlFromText(ExpandFor(cell));
                else url = AutoSendOption.Apply(PromptBuilder.BuildUrl(_req.Repo, cell), marker, out markError);
                if (markError is not null) errors.Add(cell + ": opened without auto-send (" + markError + ")");
                var cmd = LaunchCommand.Build(exe, p.Browser, p.Folder, url);
                _records.Upsert(_req.Repo, cell, p.Browser, p.Folder, p.Name);
                Program.Run(cmd);
            }
            catch (Exception e) when (e is ArgumentException or IOException or UnauthorizedAccessException or Win32Exception)
            {
                errors.Add(cell + ": " + e.Message);
            }
        }
        Program.SaveLastChoice(profiles[0].Browser, profiles[0].Folder);
        if (noteEdited)
            MessageBox.Show("Edited prompts are not auto-sent by the helper script. Press Send yourself in each chat.", Text, MessageBoxButtons.OK, MessageBoxIcon.Information);
        if (errors.Count > 0)
            MessageBox.Show("Some chats could not be started:\r\n\r\n" + string.Join("\r\n", errors), Text, MessageBoxButtons.OK, MessageBoxIcon.Warning);
        Close();
    }

    /// <summary>Built-in auto-send: records first, then one SendJob per cell in order, run one at a time by the coordinator with this window hidden. Job failures are reported by the status window.</summary>
    private async Task RunNativeAsync(IReadOnlyList<(string Cell, Profile Item)> pairs, Profile first)
    {
        var errors = new List<string>();
        var jobs = new List<SendJob>();
        foreach (var (cell, p) in pairs)
        {
            try
            {
                var exe = Program.FindBrowser(p.Browser);
                if (exe is null)
                {
                    errors.Add(cell + ": the browser was not found.");
                    continue;
                }
                _records.Upsert(_req.Repo, cell, p.Browser, p.Folder, p.Name);
                jobs.Add(new SendJob(_req.Repo, cell, p.Browser, p.Folder, exe, Kind: PromptKind.Cell, PromptText: ExpandFor(cell)));
            }
            catch (Exception e) when (e is ArgumentException or IOException or UnauthorizedAccessException)
            {
                errors.Add(cell + ": " + e.Message);
            }
        }
        Program.SaveLastChoice(first.Browser, first.Folder);
        var settings = AutoSendOption.AllowForRun(_settingsPath, _req.Repo);
        Hide();
        try
        {
            if (jobs.Count > 0) await SendCoordinator.RunAsync(jobs.ToArray(), settings, Program.DataDirectory, default);
            if (errors.Count > 0)
                MessageBox.Show("Some chats could not be started:\r\n\r\n" + string.Join("\r\n", errors), Text, MessageBoxButtons.OK, MessageBoxIcon.Warning);
        }
        finally
        {
            Close();
        }
    }
}
