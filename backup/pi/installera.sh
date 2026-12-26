#!/bin/sh
# Lägger in den nattliga backupen på en Raspberry Pi (Raspberry Pi OS eller annan Linux med systemd).
# Kör:  sudo sh installera.sh
set -e
[ "$(id -u)" = 0 ] || { echo "Kör med sudo: sudo sh installera.sh"; exit 1; }
cd "$(dirname "$0")"
id utfbackup >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin utfbackup
install -m 755 backup.py /usr/local/bin/utforandeintyg-backup
install -d -m 750 -o utfbackup -g utfbackup /var/lib/utforandeintyg-backup
install -d -m 750 -o root -g utfbackup /etc/utforandeintyg-backup
T=/etc/utforandeintyg-backup/token
if [ ! -s "$T" ]; then
  (umask 077; python3 -c "import secrets; print(secrets.token_urlsafe(32))" > "$T")
  chown root:utfbackup "$T"; chmod 640 "$T"
fi
cat > /etc/systemd/system/utforandeintyg-backup.service <<'U'
[Unit]
Description=Krypterad backup av Utförandeintyg
Wants=network-online.target
After=network-online.target
[Service]
Type=oneshot
User=utfbackup
ExecStart=/usr/local/bin/utforandeintyg-backup
ProtectSystem=strict
ReadWritePaths=/var/lib/utforandeintyg-backup
ProtectHome=yes
PrivateTmp=yes
NoNewPrivileges=yes
U
cat > /etc/systemd/system/utforandeintyg-backup.timer <<'U'
[Unit]
Description=Nattlig backup av Utförandeintyg
[Timer]
OnCalendar=*-*-* 02:40
RandomizedDelaySec=20min
# Var datorn avstängd i natt körs den så snart den startar
Persistent=true
[Install]
WantedBy=timers.target
U
systemctl daemon-reload
systemctl enable --now utforandeintyg-backup.timer
echo
echo "Inlagt. Skicka den här koden till Claude. Den är inte hemlig:"
python3 -c "import hashlib; print(hashlib.sha256(open('$T').read().strip().encode()).hexdigest())"
