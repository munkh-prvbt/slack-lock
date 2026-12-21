import Adw from 'gi://Adw';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {clearPin, isPinSet, setPin} from './pin.js';

export default class SlackLockPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        const page = new Adw.PreferencesPage();
        window.add(page);

        const lockGroup = new Adw.PreferencesGroup({title: 'Locking'});
        page.add(lockGroup);
        const timeoutRow = Adw.SpinRow.new_with_range(1, 5, 1);
        timeoutRow.title = 'Lock after (minutes)';
        timeoutRow.subtitle = 'Minutes Slack can go unused before it locks';
        settings.bind('timeout-minutes', timeoutRow, 'value', 0);
        lockGroup.add(timeoutRow);

        const pinGroup = new Adw.PreferencesGroup({title: 'PIN'});
        page.add(pinGroup);

        const statusRow = new Adw.ActionRow({title: 'Status'});
        const clearButton = new Gtk.Button({label: 'Clear PIN', valign: Gtk.Align.CENTER});
        clearButton.add_css_class('destructive-action');
        clearButton.connect('clicked', () => clearPin(settings));
        statusRow.add_suffix(clearButton);
        pinGroup.add(statusRow);

        const pinRow = new Adw.PasswordEntryRow({title: 'New PIN', show_apply_button: true});
        pinRow.connect('apply', () => {
            const pin = pinRow.get_text();
            if (pin.length < 4) {
                window.add_toast(new Adw.Toast({title: 'PIN must be at least 4 characters'}));
                return;
            }
            setPin(settings, pin);
            pinRow.set_text('');
            window.add_toast(new Adw.Toast({title: 'PIN saved'}));
        });
        pinGroup.add(pinRow);

        const syncStatus = () => {
            const set = isPinSet(settings);
            statusRow.subtitle = set ? 'PIN is set — locking is active' : 'No PIN — Slack will not lock';
            clearButton.sensitive = set;
        };
        settings.connect('changed::pin-hash', syncStatus);
        syncStatus();
    }
}
