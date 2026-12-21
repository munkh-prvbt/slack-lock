import GLib from 'gi://GLib';

function hash(salt, pin) {
    return GLib.compute_checksum_for_string(GLib.ChecksumType.SHA256, salt + pin, -1);
}

export function isPinSet(settings) {
    return settings.get_string('pin-hash') !== '';
}

export function checkPin(settings, pin) {
    return isPinSet(settings) &&
        hash(settings.get_string('pin-salt'), pin) === settings.get_string('pin-hash');
}

export function setPin(settings, pin) {
    const salt = GLib.uuid_string_random();
    settings.set_string('pin-salt', salt);
    settings.set_string('pin-hash', hash(salt, pin));
}

export function clearPin(settings) {
    settings.reset('pin-hash');
    settings.reset('pin-salt');
}
