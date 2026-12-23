import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Meta from 'gi://Meta';
import Pango from 'gi://Pango';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import {QuickToggle, SystemIndicator} from 'resource:///org/gnome/shell/ui/quickSettings.js';

import {checkPin, isPinSet} from './pin.js';

const SLACK_APP_ID = 'slack.desktop';
const TICK_SECONDS = 2;
const PUNS = [
    'Slack is taking a little slack-ation',
    'Sorry, this channel is under lock and key-board',
    'Message received… but you’re not getting in',
    'You’ve been huddled out',
    'No slacking off — PIN first',
    'This workspace is out of office',
    'Emoji-nally unavailable right now',
    'Thread carefully: PIN required',
    'Gone fishing for compliments in #random',
    'This DM is Do-Not-Mess',
    'Unread messages, unreadable for you',
    'Status: away-some',
    'Channeling my inner vault',
    'Let’s circle back… after the PIN',
    'Ping me when you know the PIN',
    'Reacting with :lock: to this situation',
    'Hold on, I’m in a meeting with myself',
    'Workspace? More like work-sleeping',
    'This notification has been snoozed with prejudice',
    'Per my last message: no',
    'Taking this offline',
    'Bandwidth for you: zero',
    'Let’s take this to a private (PIN) channel',
    'Slack is currently pretending to be busy',
    'You shall not @here',
    'Locked tighter than #general on a Friday',
];

function isSlackWindow(win) {
    if (!win || win.get_window_type() !== Meta.WindowType.NORMAL)
        return false;
    const app = Shell.WindowTracker.get_default().get_window_app(win);
    return app?.get_id() === SLACK_APP_ID || win.get_wm_class()?.toLowerCase() === 'slack';
}

function wrappedLabel(text, styleClass) {
    const label = new St.Label({text, style_class: styleClass, x_align: Clutter.ActorAlign.CENTER});
    label.clutter_text.line_wrap = true;
    label.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
    return label;
}

function slackWindows() {
    return global.display.list_all_windows().filter(isSlackWindow);
}

const LockToggle = GObject.registerClass(
class LockToggle extends QuickToggle {
    _init() {
        super._init({title: 'Slack Lock', iconName: 'system-lock-screen-symbolic', toggleMode: true, checked: true});
        this.connect('notify::checked', () => {
            this.subtitle = this.checked ? null : 'Paused';
        });
    }
});

const HINT_IDLE = 'Click to unlock';
const HINT_PROMPT = 'Enter to unlock · Esc to leave';

export default class SlackLockExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._idleMonitor = global.backend.get_core_idle_monitor();
        this._overlays = new Map();
        this._prompt = null;
        this._overviewHiddenId = 0;
        this._slackFocused = isSlackWindow(global.display.focus_window);
        this._lastUsed = GLib.get_monotonic_time();
        this._locked = false;
        this._paused = false;
        this._addToggle();

        this._focusId = global.display.connect('notify::focus-window', () => this._onFocusChanged());
        this._mapId = global.window_manager.connect('map', () => this._syncOverlays());
        this._pinChangedId = this._settings.connect('changed::pin-hash', () => {
            if (!isPinSet(this._settings))
                this._unlock();
        });
        this._tickId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, TICK_SECONDS, () => this._tick());

        if (isPinSet(this._settings))
            this._lock();
        else
            Main.notify('Slack Lock', 'Set a PIN in the extension preferences to enable locking.');
    }

    disable() {
        GLib.Source.remove(this._tickId);
        global.display.disconnect(this._focusId);
        global.window_manager.disconnect(this._mapId);
        this._settings.disconnect(this._pinChangedId);
        Main.sessionMode.disconnect(this._sessionModeId);
        this._indicator.quickSettingsItems.forEach(item => item.destroy());
        this._indicator.destroy();
        this._indicator = null;
        this._cancelDeferredPrompt();
        this._endPrompt();
        this._removeOverlays();
        this._settings = null;
        this._idleMonitor = null;
        this._overlays = null;
    }

    _addToggle() {
        this._indicator = new SystemIndicator();
        const pausedIcon = this._indicator._addIndicator();
        pausedIcon.icon_name = 'changes-allow-symbolic';
        pausedIcon.visible = false;

        const toggle = new LockToggle();
        toggle.connect('notify::checked', () => {
            this._paused = !toggle.checked;
            pausedIcon.visible = this._paused;
            // Resuming after a long pause shouldn't lock Slack on the spot.
            if (!this._paused)
                this._lastUsed = this._now();
        });
        this._indicator.quickSettingsItems.push(toggle);
        Main.panel.statusArea.quickSettings.addExternalIndicator(this._indicator);

        // The lock screen has a quick settings menu too; keep the toggle out of it.
        const syncVisible = () => {
            toggle.visible = !Main.sessionMode.isLocked;
        };
        this._sessionModeId = Main.sessionMode.connect('updated', syncVisible);
        syncVisible();
    }

    _now() {
        return GLib.get_monotonic_time();
    }

    _touch() {
        if (this._slackFocused && !this._locked) {
            const lastInput = this._now() - this._idleMonitor.get_idletime() * 1000;
            this._lastUsed = Math.max(this._lastUsed, lastInput);
        }
    }

    _tick() {
        this._touch();
        const timeoutUs = this._settings.get_int('timeout-minutes') * 60 * 1e6;
        if (this._locked)
            this._syncOverlays();
        else if (!this._paused && isPinSet(this._settings) && this._now() - this._lastUsed > timeoutUs)
            this._lock();
        return GLib.SOURCE_CONTINUE;
    }

    _onFocusChanged() {
        // Credit the time Slack was in use before focus moved away.
        this._touch();
        const win = global.display.focus_window;
        this._slackFocused = isSlackWindow(win);
        if (this._slackFocused && this._locked)
            this._startPrompt(win);
        else if (!this._slackFocused)
            this._endPrompt();
    }

    _lock() {
        this._locked = true;
        this._pun = PUNS[Math.floor(Math.random() * PUNS.length)];
        this._syncOverlays();
        // Otherwise keystrokes would still reach Slack behind the overlay.
        if (isSlackWindow(global.display.focus_window))
            global.display.unset_input_focus(global.get_current_time());
    }

    _unlock() {
        this._locked = false;
        this._lastUsed = this._now();
        this._cancelDeferredPrompt();
        this._endPrompt();
        this._removeOverlays();
    }

    _syncOverlays() {
        if (!this._locked)
            return;
        for (const win of slackWindows()) {
            const actor = win.get_compositor_private();
            if (actor && !this._overlays.has(win))
                this._addOverlay(win, actor);
        }
    }

    _addOverlay(win, actor) {
        const box = new St.BoxLayout({
            vertical: true,
            style_class: 'slack-lock-overlay-box',
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
        });
        box.add_child(new St.Icon({
            icon_name: 'system-lock-screen-symbolic',
            style_class: 'slack-lock-overlay-icon',
            x_align: Clutter.ActorAlign.CENTER,
        }));
        box.add_child(wrappedLabel(this._pun, 'slack-lock-overlay-label'));
        const entry = new St.PasswordEntry({
            hint_text: 'PIN',
            can_focus: true,
            style_class: 'slack-lock-entry',
            x_align: Clutter.ActorAlign.CENTER,
        });
        box.add_child(entry);
        const error = new St.Label({text: '', style_class: 'slack-lock-error', x_align: Clutter.ActorAlign.CENTER});
        box.add_child(error);
        const hint = new St.Label({text: HINT_IDLE, style_class: 'slack-lock-overlay-hint', x_align: Clutter.ActorAlign.CENTER});
        box.add_child(hint);

        // Reactive so the pointer picks the overlay instead of the Slack surface beneath it.
        const overlay = new St.Bin({style_class: 'slack-lock-overlay', reactive: true, child: box});
        actor.add_child(overlay);
        const parts = {win, overlay, entry, error, hint};

        const place = () => {
            // The actor spans the buffer rect, which includes client-side shadows.
            const frame = win.get_frame_rect();
            const buffer = win.get_buffer_rect();
            overlay.set_position(frame.x - buffer.x, frame.y - buffer.y);
            overlay.set_size(frame.width, frame.height);
            actor.set_child_above_sibling(overlay, null);
        };
        place();

        const sizeId = win.connect('size-changed', place);
        const childId = actor.connect('child-added', place);
        // While prompting, the overlay holds the grab, so outside clicks arrive here too.
        overlay.connect('captured-event', (_actor, event) => {
            const type = event.type();
            if (type !== Clutter.EventType.BUTTON_PRESS && type !== Clutter.EventType.TOUCH_BEGIN)
                return Clutter.EVENT_PROPAGATE;
            if (this._prompt?.parts === parts) {
                if (overlay.contains(global.stage.get_event_actor(event)))
                    return Clutter.EVENT_PROPAGATE;
                this._leavePrompt();
                return Clutter.EVENT_STOP;
            }
            win.activate(global.get_current_time());
            this._startPrompt(win);
            return Clutter.EVENT_STOP;
        });
        entry.clutter_text.connect('activate', () => this._tryUnlock(parts));
        entry.clutter_text.connect('key-press-event', (_actor, event) => {
            if (event.get_key_symbol() !== Clutter.KEY_Escape)
                return Clutter.EVENT_PROPAGATE;
            this._leavePrompt();
            return Clutter.EVENT_STOP;
        });
        overlay.connect('destroy', () => {
            win.disconnect(sizeId);
            actor.disconnect(childId);
            // pushModal already dropped the grab when its actor was destroyed.
            if (this._prompt?.parts === parts)
                this._prompt = null;
            this._overlays?.delete(win);
        });
        this._overlays.set(win, parts);
    }

    _removeOverlays() {
        for (const {overlay} of [...this._overlays.values()])
            overlay.destroy();
    }

    _startPrompt(win) {
        if (this._prompt || Main.sessionMode.isLocked)
            return;
        const parts = this._overlays.get(win);
        if (!parts)
            return;
        // The overlay isn't on screen (only its clone is) until the overview closes.
        if (Main.overview.visible) {
            this._deferPrompt(win);
            return;
        }

        const grab = Main.pushModal(parts.overlay, {actionMode: Shell.ActionMode.NORMAL});
        if (grab.get_seat_state() !== Clutter.GrabState.ALL) {
            Main.popModal(grab);
            return;
        }
        this._prompt = {grab, parts};
        parts.hint.text = HINT_PROMPT;
        parts.entry.grab_key_focus();
    }

    _deferPrompt(win) {
        this._cancelDeferredPrompt();
        this._overviewHiddenId = Main.overview.connect('hidden', () => {
            this._cancelDeferredPrompt();
            if (this._locked && global.display.focus_window === win)
                this._startPrompt(win);
        });
    }

    _cancelDeferredPrompt() {
        if (this._overviewHiddenId) {
            Main.overview.disconnect(this._overviewHiddenId);
            this._overviewHiddenId = 0;
        }
    }

    _endPrompt() {
        if (!this._prompt)
            return;
        const {grab, parts} = this._prompt;
        this._prompt = null;
        Main.popModal(grab);
        parts.entry.set_text('');
        parts.error.text = '';
        parts.hint.text = HINT_IDLE;
    }

    _leavePrompt() {
        this._endPrompt();
        // Keep keystrokes from reaching the still-focused Slack window.
        if (isSlackWindow(global.display.focus_window))
            global.display.unset_input_focus(global.get_current_time());
    }

    _tryUnlock(parts) {
        if (!checkPin(this._settings, parts.entry.get_text())) {
            parts.entry.set_text('');
            parts.error.text = 'Wrong PIN';
            return;
        }
        const {win} = parts;
        this._unlock();
        if (win.get_compositor_private() && global.display.focus_window !== win)
            win.activate(global.get_current_time());
    }
}
