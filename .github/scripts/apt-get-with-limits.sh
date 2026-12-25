#!/usr/bin/env bash
# apt-get for GitHub's Ubuntu runners, with a time limit on downloads.
#
# Runners download packages from a cloud mirror first, usually Azure's. It mostly takes seconds, but
# some connections get under 100 KB/s, and a 66 MB install then takes 15 minutes. When a download
# passes the limit, this drops the first mirror and carries on from the next (Ubuntu's own),
# keeping the packages that already arrived. The second try has no limit. Only downloads are ever
# stopped, never an install.
#
# Installed as /usr/local/sbin/apt-get, which sudo finds before /usr/bin, so it also covers the
# apt-get commands `playwright install-deps` runs:
#   sudo install -m 755 .github/scripts/apt-get-with-limits.sh /usr/local/sbin/apt-get
set -u

apt=/usr/bin/apt-get
mirrors=/etc/apt/apt-mirrors.txt
limit=60

case " $* " in
    *" update "*) download=("$@") ;;
    *" install "*) download=("$@" --download-only) ;;
    *) exec "$apt" "$@" ;;
esac

# A download that fails for another reason runs again below, which reports the error
timeout --kill-after=10 "$limit" "$apt" "${download[@]}"
status=$?

# A finished update has nothing left to do; an install still has to install what it downloaded
if [ "$status" -eq 0 ] && [ "${download[*]}" = "$*" ]; then
    exit 0
fi

if [ "$status" -eq 124 ] || [ "$status" -eq 137 ]; then
    if grep -q "priority:1$" "$mirrors" && grep -q "priority:2$" "$mirrors"; then
        echo "::notice::apt-get took over ${limit}s; switching to the next Ubuntu mirror"
        sed -i "/priority:1$/d" "$mirrors"
    else
        echo "::notice::apt-get took over ${limit}s, and there is no other mirror to switch to"
    fi
fi

exec "$apt" "$@"
