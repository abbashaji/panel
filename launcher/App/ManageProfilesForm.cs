using System.Drawing;
using System.Drawing.Drawing2D;
using System.Windows.Forms;
using BlueprintLauncher.Core;

namespace BlueprintLauncher.App;

/// <summary>Modal window to edit the list of browsers and profiles the start windows offer. Saves profiles.json through ProfileSelection. Reads only local files; opens no network connection.</summary>
internal sealed class ManageProfilesForm : Form
{
    private const int Pad = 32;
    private const int ContentWidth = 716;
    private const int RowWidth = 690;

    private readonly string _path = ProfileSelection.DefaultPath();
    private readonly List<Profile> _detected;
    private readonly ProfileSelection _saved;
    private readonly HashSet<(string, string)> _new = new();
    private readonly Dictionary<(string, string), CheckBox> _boxes = new();
    private readonly FlowLayoutPanel _list = new() { BackColor = Theme.Window, AutoScroll = true, WrapContents = false, FlowDirection = FlowDirection.TopDown };
    private readonly Label _status;
    private readonly AccentButton _save = new() { Text = "Save" };
    private readonly SecondaryButton _cancel = new() { Text = "Cancel", DialogResult = DialogResult.Cancel };

    public ManageProfilesForm()
    {
        _detected = Program.DetectedProfiles().ToList();
        _saved = ProfileSelection.Load(_path);
        foreach (var p in _saved.NewSinceSaved(_detected)) _new.Add((p.Browser, p.Folder));
        var chosen = new HashSet<(string, string)>(_saved.Filter(_detected).Select(p => (p.Browser, p.Folder)));

        Text = "Blueprint Launcher \u00B7 browsers and profiles";
        BackColor = Theme.Window;
        ForeColor = Theme.Text;
        DoubleBuffered = true;
        FormBorderStyle = FormBorderStyle.FixedDialog;
        MaximizeBox = false;
        MinimizeBox = false;
        ShowInTaskbar = true;
        StartPosition = FormStartPosition.CenterScreen;
        ClientSize = new Size(780, 652);
        CancelButton = _cancel;

        Controls.Add(Labels.Create("Browsers and profiles", Theme.Ui(22, FontStyle.Bold), Theme.Text, Pad, 28, ContentWidth, 32));
        Controls.Add(Labels.Create("Tick the profiles the start windows should offer. You can change this any time.", Theme.Ui(13), Theme.Muted, Pad, 66, ContentWidth, 20));
        _list.Bounds = new Rectangle(Pad, 104, ContentWidth, 448);
        Controls.Add(_list);
        BuildRows(chosen);

        _status = Labels.Create("", Theme.Ui(12.5f), Theme.Ready, Pad, 562, ContentWidth, 22);
        Controls.Add(_status);
        var everything = CreateLink("Use everything found", new Rectangle(Pad, 604, 200, 22), ContentAlignment.MiddleLeft);
        everything.Click += (_, _) => SetAll(null, true);
        Controls.Add(everything);
        _save.Bounds = new Rectangle(Pad + ContentWidth - 200, 592, 200, 44);
        _cancel.Bounds = new Rectangle(_save.Left - 12 - 120, 592, 120, 44);
        Controls.Add(_cancel);
        Controls.Add(_save);
        _save.Click += (_, _) => SaveList();
    }

    private void BuildRows(HashSet<(string, string)> chosen)
    {
        _list.SuspendLayout();
        if (_detected.Count == 0)
            _list.Controls.Add(Labels.Create("No browser profile found on this PC.", Theme.Ui(13.5f), Theme.Muted, 0, 12, RowWidth, 24));
        foreach (var group in _detected.GroupBy(p => p.Browser))
        {
            var items = group.ToList();
            _list.Controls.Add(GroupHeader(group.Key, items.Count));
            foreach (var p in items)
            {
                var key = (p.Browser, p.Folder);
                if (_boxes.ContainsKey(key)) continue;
                _list.Controls.Add(ProfileRow(p, chosen.Contains(key)));
            }
        }
        foreach (var (browser, folder) in _saved.Missing(_detected))
            _list.Controls.Add(MissingRow(browser, folder));
        _list.ResumeLayout();
    }

    private Panel GroupHeader(string browser, int count)
    {
        var name = Program.DisplayBrowser(browser);
        var font = Theme.Ui(15, FontStyle.Bold);
        var nameWidth = TextRenderer.MeasureText(name, font, Size.Empty, TextFormatFlags.NoPadding).Width + 10;
        var panel = new Panel { BackColor = Theme.Window, Size = new Size(RowWidth, 40), Margin = new Padding(0, 10, 0, 2) };
        panel.Controls.Add(new PictureBox { Image = BrowserIcons.Get(browser), SizeMode = PictureBoxSizeMode.StretchImage, BackColor = Theme.Window, Bounds = new Rectangle(0, 8, 24, 24) });
        panel.Controls.Add(Labels.Create(name, font, Theme.Text, 34, 8, nameWidth, 24));
        panel.Controls.Add(Labels.Create(count + (count == 1 ? " profile" : " profiles"), Theme.Ui(13), Theme.Muted, 34 + nameWidth, 10, 140, 22));
        var all = CreateLink("All", new Rectangle(RowWidth - 110, 9, 48, 22), ContentAlignment.MiddleRight);
        var none = CreateLink("None", new Rectangle(RowWidth - 56, 9, 56, 22), ContentAlignment.MiddleRight);
        all.Click += (_, _) => SetAll(browser, true);
        none.Click += (_, _) => SetAll(browser, false);
        panel.Controls.Add(all);
        panel.Controls.Add(none);
        return panel;
    }

    private Panel ProfileRow(Profile p, bool ticked)
    {
        var panel = new Panel { BackColor = Theme.Window, Size = new Size(RowWidth, 36), Margin = new Padding(0) };
        panel.Controls.Add(Avatar(p));
        var box = new CheckBox { Text = p.Name, Checked = ticked, AutoSize = false, ForeColor = Theme.Text, BackColor = Theme.Window, Font = Theme.Ui(14), Bounds = new Rectangle(40, 4, 300, 28) };
        box.CheckedChanged += (_, _) => _status.Text = "";
        panel.Controls.Add(box);
        panel.Controls.Add(Labels.Create(p.Folder, Theme.Mono(12), Theme.Muted2, 350, 9, 250, 20));
        if (_new.Contains((p.Browser, p.Folder)))
            panel.Controls.Add(Labels.Create("New", Theme.Ui(12, FontStyle.Bold), Theme.Ready, 620, 9, 60, 20));
        _boxes[(p.Browser, p.Folder)] = box;
        return panel;
    }

    private Panel MissingRow(string browser, string folder)
    {
        var panel = new Panel { BackColor = Theme.Window, Size = new Size(RowWidth, 36), Margin = new Padding(0) };
        panel.Controls.Add(Labels.Create(Program.DisplayBrowser(browser) + " \u00B7 " + folder, Theme.Ui(14), Theme.Muted3, 40, 8, 380, 22));
        panel.Controls.Add(Labels.Create("Not found", Theme.Ui(12), Theme.Muted3, 430, 9, 100, 20));
        var remove = CreateLink("Remove", new Rectangle(540, 7, 80, 22), ContentAlignment.MiddleLeft);
        remove.Click += (_, _) =>
        {
            _list.Controls.Remove(panel);
            panel.Dispose();
        };
        panel.Controls.Add(remove);
        return panel;
    }

    private static Color? ColorOf(uint? value)
        => value is { } u ? Color.FromArgb(255, Color.FromArgb(unchecked((int)u))) : null;

    private static Panel Avatar(Profile p)
    {
        var color = ColorOf(p.ThemeColor) ?? Theme.Muted3;
        var letter = p.Name.Length > 0 ? char.ToUpperInvariant(p.Name[0]).ToString() : "?";
        var light = (color.R * 299 + color.G * 587 + color.B * 114) / 1000 > 150;
        var font = Theme.Ui(12, FontStyle.Bold);
        var panel = new Panel { BackColor = Theme.Window, Bounds = new Rectangle(6, 6, 24, 24) };
        panel.Paint += (_, e) =>
        {
            e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
            using (var brush = new SolidBrush(color)) e.Graphics.FillEllipse(brush, 0, 0, 23, 23);
            Theme.DrawText(e.Graphics, letter, font, light ? Theme.OnAccent : Color.White, new Rectangle(0, 0, 24, 24), TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter);
        };
        panel.Disposed += (_, _) => font.Dispose();
        return panel;
    }

    private void SetAll(string? browser, bool value)
    {
        foreach (var (key, box) in _boxes)
            if (browser is null || key.Item1 == browser) box.Checked = value;
        _status.Text = "";
    }

    private void SaveList()
    {
        var ticked = _boxes.Where(kv => kv.Value.Checked).Select(kv => kv.Key).ToList();
        if (ticked.Count == 0)
        {
            _status.Text = "Pick at least one profile.";
            return;
        }
        if (!ProfileSelection.Save(_path, _detected, ticked))
        {
            MessageBox.Show("The list could not be saved. Check that this folder can be written:\r\n" + Path.GetDirectoryName(_path), Text, MessageBoxButtons.OK, MessageBoxIcon.Error);
            return;
        }
        DialogResult = DialogResult.OK;
        Close();
    }

    /// <summary>A small link in the launcher style; shared with the start windows.</summary>
    internal static LinkLabel CreateLink(string text, Rectangle bounds, ContentAlignment align) => new()
    {
        Text = text,
        AutoSize = false,
        Bounds = bounds,
        TextAlign = align,
        Font = Theme.Ui(13),
        BackColor = Theme.Window,
        LinkColor = Theme.Accent,
        ActiveLinkColor = Theme.Text,
        VisitedLinkColor = Theme.Accent,
        LinkBehavior = LinkBehavior.HoverUnderline,
    };

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        Theme.DarkTitleBar(Handle);
    }
}
