#!/usr/bin/env bash
# Installs Docker (from Docker's own package site) on the test server, plus git and openssl.
# For CentOS 7, CentOS Stream 8/9, Rocky Linux 8/9 and AlmaLinux 8/9. Run as root:  bash install_docker.sh
# Safe to run again: it skips whatever is already done.
set -euo pipefail

say() { echo "== $* =="; }
[ "$(id -u)" = 0 ] || { echo "Please run this as root (log in as root, or put sudo in front)."; exit 1; }

# Memory first: the store needs about 4 GB.
MEM_KB=$(awk '/^MemTotal:/ {print $2}' /proc/meminfo)
if [ "$MEM_KB" -lt 3670016 ]; then
  echo "This server has $((MEM_KB / 1024)) MB of memory; the store needs about 4 GB."
  echo "Please resize the Linode to 4 GB first (Linode dashboard > this Linode > Resize), then run this again."
  exit 1
fi

[ -r /etc/os-release ] || { echo "Can't tell which Linux this is (no /etc/os-release)."; exit 1; }
# shellcheck disable=SC1091
. /etc/os-release
MAJOR="${VERSION_ID%%.*}"
case "${ID:-}" in
  centos|rocky|almalinux|rhel|ol) ;;
  *) echo "This script is for CentOS, Rocky Linux or AlmaLinux; this server runs ${PRETTY_NAME:-an unknown Linux}."; exit 1 ;;
esac
case "$MAJOR" in
  7) PKG=yum ;;
  8|9|10) PKG=dnf ;;
  *) echo "Unsupported version: ${PRETTY_NAME:-$ID $VERSION_ID}."; exit 1 ;;
esac
say "Server: ${PRETTY_NAME:-$ID $VERSION_ID}, $((MEM_KB / 1024)) MB memory"

# CentOS 7 and CentOS 8 / Stream 8 are past their end of life: their package mirrors were moved to
# vault.centos.org, so the usual addresses no longer answer. Point them at the vault (old files kept as .bak).
fix_centos_mirrors() {
  [ "${ID:-}" = centos ] && [ "$MAJOR" -le 8 ] || return 1
  grep -lqsE 'mirror(list)?\.centos\.org' /etc/yum.repos.d/CentOS-*.repo || return 1
  say "CentOS $MAJOR's package mirrors have moved: switching to vault.centos.org"
  for f in /etc/yum.repos.d/CentOS-*.repo; do
    grep -qE 'mirror(list)?\.centos\.org' "$f" || continue
    [ -f "$f.bak" ] || cp -p "$f" "$f.bak"
    sed -i -e 's|^mirrorlist=|#mirrorlist=|' -e 's|^#\?baseurl=http://mirror\.centos\.org|baseurl=http://vault.centos.org|' "$f"
  done
}
if ! $PKG -q makecache >/dev/null 2>&1; then
  fix_centos_mirrors || true
  $PKG -q clean all >/dev/null 2>&1 || true
  $PKG -q makecache >/dev/null || { echo "The package manager ($PKG) can't reach its package sites: stopping."; exit 1; }
fi

say "Tools: git, openssl, curl, tar"
$PKG -y -q install git openssl curl tar gzip >/dev/null

if docker compose version >/dev/null 2>&1; then
  say "Docker is already installed: $(docker --version)"
else
  say "Docker Engine and Docker Compose from download.docker.com"
  # Packages that clash with Docker's own (only removed if present).
  $PKG -y -q remove docker docker-client docker-client-latest docker-common docker-latest docker-latest-logrotate \
    docker-logrotate docker-engine podman-docker >/dev/null 2>&1 || true
  curl -fsSL https://download.docker.com/linux/centos/docker-ce.repo -o /etc/yum.repos.d/docker-ce.repo
  DOCKER_PKGS=(docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin)
  if [ "$PKG" = dnf ]; then
    # --allowerasing lets Docker's containerd replace podman's runc if that's installed.
    dnf -y -q install --allowerasing "${DOCKER_PKGS[@]}" >/dev/null
  else
    yum -y -q install "${DOCKER_PKGS[@]}" >/dev/null
  fi
fi
# The firewall first: reloading it after Docker starts can drop Docker's own rules.
if systemctl is-active --quiet firewalld; then
  say "Opening port 80 (web) in the firewall"
  firewall-cmd -q --permanent --add-service=http
  firewall-cmd -q --reload
fi
systemctl enable docker >/dev/null 2>&1
systemctl start docker
docker compose version >/dev/null || { echo "Docker Compose didn't install: stopping."; exit 1; }
say "Docker is running: $(docker --version | sed 's/,.*//'), $(docker compose version --short 2>/dev/null || true)"

# Extra room for the moments Magento needs more memory than usual (a 2 GB swap file, if there isn't one).
SWAP_KB=$(awk '/^SwapTotal:/ {print $2}' /proc/meminfo)
if [ "$MEM_KB" -lt 6291456 ] && [ "$SWAP_KB" -lt 1048576 ] && [ ! -e /swapfile ]; then
  say "Adding a 2 GB swap file (/swapfile)"
  dd if=/dev/zero of=/swapfile bs=1M count=2048 status=none
  chmod 600 /swapfile
  mkswap /swapfile >/dev/null
  swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap defaults 0 0' >> /etc/fstab
elif [ -e /swapfile ] && [ "$SWAP_KB" -lt 1048576 ]; then
  say "/swapfile exists but isn't on: turning it on"
  swapon /swapfile 2>/dev/null || echo "Couldn't turn on /swapfile: check it with  swapon --show"
else
  say "Swap: $((SWAP_KB / 1024)) MB already, nothing to add"
fi


# Where the two files from the laptop go (scp them here).
mkdir -p /opt/fdp/incoming && chmod 700 /opt/fdp/incoming
say "Done. Next: get the site's files (git clone, README step 4)"
