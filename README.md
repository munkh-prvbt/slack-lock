# Slack Lock

GNOME Shell 46 extension (Ubuntu 24.04, Wayland) that covers Slack's windows with a lock
screen and asks for a PIN once Slack hasn't been used for 1–5 minutes.

"Used" means a Slack window is focused **and** you've typed or moved the mouse recently, so
walking away with Slack focused still locks it. Slack keeps running while locked.

## Why

Step away from your desk with Slack open and a coworker may "helpfully" post something
weird from your account — announcing you're buying everyone lunch, confessing a love of
Comic Sans in #general, that sort of thing. Locking your whole screen every time you stand
up is a hassle, so this locks just Slack once you've stopped using it for a bit, and
everything else on screen stays visible.

## Install

```sh
./install.sh
# log out and back in
gnome-extensions prefs slack-lock@local   # set PIN + timeout
```

Locking stays off until you set a PIN. Once one is set, Slack starts locked after every login.
Change or clear the PIN (clearing turns locking off) in the same preferences window.

To unlock, click the lock cover (or switch to Slack) and type the PIN right on it. Esc or a click
outside Slack leaves the prompt; the rest of the desktop is never blocked.

To keep Slack from locking for a while (say, during a huddle), turn off **Slack Lock** in the
quick settings menu (top-right corner). An open padlock in the top bar shows it's paused. Pausing
doesn't unlock Slack if it's already locked, and turning it back on starts a fresh countdown.
Every login starts with locking on.

Logs: `journalctl -f -o cat /usr/bin/gnome-shell`

## Limitations

- A privacy deterrent, not a security boundary: anyone at your session can disable the
  extension or clear the PIN in its preferences.
- Slack's desktop notifications still show message previews while locked — turn previews
  off in Slack if that matters.
- Slack popup menus are separate windows and aren't covered (they can't be opened while
  locked without the PIN, though).
