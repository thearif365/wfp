SERVER KIT (Windows)
====================

Attendance, payroll and HR on one computer at the head office; everyone else uses a browser.

What this computer needs
  - Windows 10 or 11 (64-bit), or Windows Server 2016 or later
  - 4 GB memory (8 GB better), 2 GB free disk plus room for data and backups
  - Administrator rights (Windows asks when setup starts)
  - Stays on, ideally with a UPS. Nothing else to install: everything is in this folder.

First install
  1. Unzip this folder anywhere (for example the Desktop).
     If Windows marked the zip as "downloaded": right-click it > Properties > tick Unblock > OK, before unzipping.
  2. Double-click setup.cmd and allow it to make changes.
  3. Answer the questions:
       - the platform owner's User ID and password (at least 8 characters). The platform owner looks after the
         installation; companies and their users are added in the program afterwards.
       - how people reach it:
           1  Office network only
           2  Office network + internet through Cloudflare Tunnel
           3  Office network + internet with your own domain and HTTPS
       - a second folder for a copy of every daily backup (see "Backups" below), or Enter for none.
  4. At the end it shows the addresses to open. They are also saved in C:\WorkforcePayroll\install-info.txt.
  5. Open the address, sign in as the platform owner, and set the product name and logo on Platform settings > Branding.

Internet through Cloudflare Tunnel (choice 2)
  Before setup: a free Cloudflare account with your domain added to it.
  In Cloudflare: Zero Trust > Networks > Tunnels > Create a tunnel > Cloudflared > give it a name.
  Copy the token from the install command it shows (the long text after "service install"); setup asks for it.
  Then in the tunnel's "Public hostname" tab add: subdomain (e.g. payroll), your domain, service HTTP, URL localhost:4320.
  Timekeepers on phones then use https://payroll.your-domain from any site.

Internet with your own domain (choice 3)
  Before setup: point the domain (an A record, e.g. payroll.example.com) to this office's public IP address,
  and on the router forward ports 80 and 443 to this computer. The HTTPS certificate is fetched and renewed by itself.

Backups
  Every day at 02:00 the program saves a backup of each company and a copy of the whole database in
  C:\WorkforcePayroll\backups (the time and how many days to keep are on Platform settings > Backups).
  The second folder gets a copy of the same files after each daily run. Good choices:
    - another disk in this computer, or a USB disk that stays plugged in (for example E:\Backups)
    - a folder that OneDrive or Google Drive keeps in the cloud (for example C:\Users\Office\OneDrive\Backups)
  A network folder (\\server\share\backups) works only if this computer's own account may write there:
  the program runs as a Windows service, which does not see mapped drive letters or your own network password.
  Platform > Backups shows after each run whether the copy worked.
  To add or change the second folder later, run setup again:
    setup.cmd -BackupCopyDir E:\Backups          (or -NoBackupCopy to stop copying)
  Restoring one company is done in the program (Setup > Backups, or Platform > Backups); a large company takes a few minutes.

Updating
  Unzip the new version anywhere and double-click its update.cmd. It makes a full backup first (copied to the
  second folder too) and keeps the old program as app.previous.

Removing
  Double-click uninstall.cmd in C:\WorkforcePayroll. It removes the services only; data and backups stay.

Where things are (C:\WorkforcePayroll)
  config\    settings and passwords (only administrators can open it)
  data\      the database, and employees' photos and documents (data\files)
  backups\   daily backups and the backup made before each update
  logs\      program, setup and update logs (send these to support if something goes wrong)

Try first without changing anything
  powershell -ExecutionPolicy Bypass -File setup.ps1 -DryRun
