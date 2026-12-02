# Updating Blap

All builds are published on the **[Blap releases page](https://github.com/Enkimin/blap/releases)**.
Grab the newest file for your platform below.

## Windows
Automatic — when a new version is out, Blap shows a **"New update"** prompt; click it and Blap
updates itself. (Or download the latest `Blap-Setup-X.Y.Z.exe` and run it.)

## Linux
Blap can't update itself on Linux (packages are owned by your package manager / the flatpak
sandbox), so it shows the same **"New update"** prompt in-app (and a desktop notification when
Blap is in the background) — its **Update** button opens this page. Then update with one
command for your format:

### Flatpak (Bazzite, etc.)
If Blap came from its Flatpak repository, click **Update** in Blap's "New update" prompt and it
installs the new version and restarts (the first time, your desktop asks whether Blap may update
itself). It also updates with your other Flatpak apps:
```
flatpak update
```
If you installed it from a `.flatpak` file, move it onto the repository once (your data is kept):
```
flatpak remote-add --user --if-not-exists blap https://blap.utn.lol/flatpak/blap.flatpakrepo
flatpak install --user --reinstall blap lol.utn.blap
```
Or skip the repository, download the new `Blap-X.Y.Z-x86_64.flatpak` and:
```
flatpak install --user Blap-X.Y.Z-x86_64.flatpak
```

### Debian / Ubuntu / Mint (`.deb`)
If Blap's apt repository is set up, Blap updates with the rest of your system:
```
sudo apt update && sudo apt upgrade
```
The `.deb` sets the repository up by itself from version 1.2.4 on. If you installed an older
`.deb`, add it once by hand:
```
sudo curl -fsSLo /usr/share/keyrings/blap-archive-keyring.gpg https://github.com/Enkimin/blap/releases/download/apt/blap-archive-keyring.gpg
echo "deb [signed-by=/usr/share/keyrings/blap-archive-keyring.gpg] https://github.com/Enkimin/blap/releases/download apt/" | sudo tee /etc/apt/sources.list.d/blap.list
sudo apt update && sudo apt install blap
```
Or skip the repository and install the new file directly:
```
sudo apt install ./blap_X.Y.Z_amd64.deb
```

### Arch
If Blap's pacman repository is set up, Blap updates with the rest of your system:
```
sudo pacman -Syu
```
To set it up once:
```
curl -fsSLO https://github.com/Enkimin/blap/releases/download/pacman/blap-archive-keyring.asc
sudo pacman-key --add blap-archive-keyring.asc
sudo pacman-key --lsign-key BA2C25D116627C6542CE81551FE7D3200D56A827
printf '\n[blap]\nServer = https://github.com/Enkimin/blap/releases/download/pacman\n' | sudo tee -a /etc/pacman.conf
sudo pacman -Sy blap
```
Or skip the repository and install the new file directly (1.2.4 or newer; older files ask for a
package Arch has removed):
```
sudo pacman -U blap-X.Y.Z.pacman
```

### Portable (`.tar.gz`)
Extract the new tarball over your existing copy and run the `blap` executable — no install needed.

---
_Replace `X.Y.Z` with the version from the [releases page](https://github.com/Enkimin/blap/releases)._
