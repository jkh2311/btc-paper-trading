using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Windows.Forms;
using Microsoft.Win32;

internal sealed class LocalAccount
{
    private readonly string path;
    internal LocalAccount(string path) { this.path = path; }

    internal bool Exists()
    {
        try { File.GetAttributes(path); return true; }
        catch (FileNotFoundException) { return false; }
        catch (DirectoryNotFoundException) { return false; }
    }

    private static byte[] Derive(string password, byte[] salt)
    {
        using (var kdf = new Rfc2898DeriveBytes(password, salt, 600000, HashAlgorithmName.SHA256))
            return kdf.GetBytes(32);
    }

    internal void Register(string id, string password)
    {
        if (String.IsNullOrWhiteSpace(id) || String.IsNullOrEmpty(password))
            throw new ArgumentException("아이디와 비밀번호를 입력해 주세요.");
        Directory.CreateDirectory(Path.GetDirectoryName(path));
        byte[] salt = new byte[16];
        using (var rng = RandomNumberGenerator.Create()) rng.GetBytes(salt);
        string temp = path + "." + Guid.NewGuid().ToString("N");
        try
        {
            File.WriteAllLines(temp, new[] { "1", Convert.ToBase64String(Encoding.UTF8.GetBytes(id)),
                Convert.ToBase64String(salt), Convert.ToBase64String(Derive(password, salt)) });
            File.Move(temp, path);
        }
        finally { File.Delete(temp); }
    }

    internal bool Matches(string id, string password)
    {
        string[] lines = File.ReadAllLines(path);
        if (lines.Length != 4 || lines[0] != "1") throw new InvalidDataException();
        byte[] salt = Convert.FromBase64String(lines[2]);
        byte[] expected = Convert.FromBase64String(lines[3]);
        if (salt.Length != 16 || expected.Length != 32) throw new InvalidDataException();
        byte[] actual = Derive(password, salt);
        int difference = 0;
        for (int i = 0; i < actual.Length; i++) difference |= actual[i] ^ expected[i];
        return difference == 0 && Convert.ToBase64String(Encoding.UTF8.GetBytes(id)) == lines[1];
    }
}

internal sealed class LoginWindow : Form
{
    private readonly TextBox user = new TextBox(), password = new TextBox(), confirm = new TextBox();
    private readonly Label status = new Label();
    private readonly Button submit = new Button();
    private readonly LocalAccount account;
    private readonly bool registering;

    internal LoginWindow(LocalAccount account)
    {
        this.account = account;
        registering = !account.Exists();
        Text = registering ? "한이네프로그램 · PC 계정 등록" : "한이네프로그램 · PC 로그인";
        Font = new Font("Malgun Gothic", 10);
        AutoScaleDimensions = new SizeF(96, 96);
        BackColor = Color.FromArgb(17, 24, 34);
        ForeColor = Color.FromArgb(241, 244, 246);
        AutoScaleMode = AutoScaleMode.Dpi;
        StartPosition = FormStartPosition.CenterScreen;
        FormBorderStyle = FormBorderStyle.FixedDialog;
        MaximizeBox = false;
        ClientSize = new Size(420, registering ? 478 : 407);
        var icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        if (icon != null) Icon = icon;

        var heading = new Label {
            Text = registering ? "PC 계정 등록" : "PC 로그인",
            Font = new Font(Font.FontFamily, 21, FontStyle.Bold),
            AutoSize = true, Location = new Point(29, 48)
        };
        var brand = new Label {
            Text = "한이네프로그램", AutoSize = true, Location = new Point(33, 23),
            ForeColor = Color.FromArgb(154, 215, 195)
        };
        Controls.Add(brand);
        Controls.Add(heading);
        var divider = new Panel { BackColor = Color.FromArgb(54, 66, 78) };
        divider.SetBounds(32, 108, 356, 1);
        Controls.Add(divider);

        AddField("아이디", user, 128, false);
        AddField("비밀번호", password, 199, true);
        if (registering) AddField("비밀번호 확인", confirm, 270, true);
        int y = registering ? 345 : 274;
        status.SetBounds(32, y, 356, 49);
        status.ForeColor = Color.FromArgb(249, 177, 163);
        if (registering)
        {
            status.Text = "이 PC에서 사용할 계정을 등록해 주세요.";
            status.ForeColor = Color.FromArgb(175, 188, 200);
            status.TextChanged += delegate { status.ForeColor = Color.FromArgb(249, 177, 163); };
        }
        Controls.Add(status);
        submit.SetBounds(32, y + 54, 356, 47);
        submit.Text = registering ? "등록하고 열기" : "로그인";
        submit.Font = new Font(Font, FontStyle.Bold);
        submit.FlatStyle = FlatStyle.Flat;
        submit.FlatAppearance.BorderSize = 0;
        submit.BackColor = Color.FromArgb(158, 225, 203);
        submit.ForeColor = Color.FromArgb(13, 40, 34);
        submit.FlatAppearance.MouseOverBackColor = Color.FromArgb(181, 237, 218);
        submit.Cursor = Cursors.Hand;
        Controls.Add(submit);
        AcceptButton = submit;
        submit.Click += Submit;
        ActiveControl = user;
    }

    private void AddField(string title, TextBox field, int y, bool secret)
    {
        var label = new Label { Text = title, AutoSize = true, Location = new Point(32, y) };
        Controls.Add(label);
        var edge = new Panel { BackColor = Color.FromArgb(65, 78, 91), Padding = new Padding(1) };
        edge.SetBounds(32, y + 23, 356, 40);
        var surface = new Panel { Dock = DockStyle.Fill, BackColor = Color.FromArgb(29, 40, 52) };
        field.SetBounds(12, 8, 326, 24);
        field.Anchor = AnchorStyles.Left | AnchorStyles.Right | AnchorStyles.Top;
        field.BorderStyle = BorderStyle.None;
        field.BackColor = surface.BackColor;
        field.ForeColor = ForeColor;
        field.AccessibleName = title;
        field.UseSystemPasswordChar = secret;
        field.Enter += delegate { edge.BackColor = Color.FromArgb(158, 225, 203); };
        field.Leave += delegate { edge.BackColor = Color.FromArgb(65, 78, 91); };
        surface.Click += delegate { field.Focus(); };
        edge.Controls.Add(surface);
        Controls.Add(edge);
        surface.Controls.Add(field);
    }

    private async void Submit(object sender, EventArgs args)
    {
        string id = user.Text.Trim(), secret = password.Text;
        if (id.Length == 0 || secret.Length == 0) { status.Text = "아이디와 비밀번호를 입력해 주세요."; return; }
        if (registering && secret != confirm.Text) { status.Text = "비밀번호 확인이 일치하지 않습니다."; return; }
        submit.Enabled = false;
        try
        {
            bool allowed = await System.Threading.Tasks.Task.Run(() => {
                if (registering) { account.Register(id, secret); return true; }
                return account.Matches(id, secret);
            });
            if (IsDisposed || Disposing) return;
            if (!allowed) { status.Text = "아이디 또는 비밀번호를 확인해 주세요."; password.SelectAll(); password.Focus(); return; }
            DialogResult = DialogResult.OK;
        }
        catch (Exception) { if (!IsDisposed) status.Text = "PC 계정 파일을 확인할 수 없습니다. 창을 닫고 다시 실행해 주세요."; }
        finally { if (!IsDisposed) submit.Enabled = true; }
    }

    [STAThread]
    private static void Main()
    {
        Application.EnableVisualStyles();
        try
        {
            string file = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                                       "HanineDesktop", "account.v1");
            using (var window = new LoginWindow(new LocalAccount(file)))
                if (window.ShowDialog() != DialogResult.OK) return;
            string browser = Registry.GetValue(@"HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Uninstall\HanineDesktop",
                                               "BrowserPath", null) as string;
            if (String.IsNullOrEmpty(browser) || !File.Exists(browser))
                throw new FileNotFoundException();
            Process.Start(new ProcessStartInfo(browser, "--app=https://jkh2311.github.io/btc-paper-trading/") { UseShellExecute = false });
        }
        catch (Exception) { MessageBox.Show("PC 계정 파일과 브라우저 설치 상태를 확인해 주세요.", "한이네프로그램"); }
    }
}
