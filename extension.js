'use strict';

import GLib from 'gi://GLib';
import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';

import { Field } from './const.js';
import Effect from './effect.js';
import History from './history.js';

const initSettings = (settings, entries) => {
    const getValue = (name, type) => ({
        'b': () => settings.get_boolean(name),
        'd': () => settings.get_double(name),
        'i': () => settings.get_int(name),
        's': () => settings.get_string(name),
    }[type]());
    const ids = [];
    entries.forEach(([name, type, func]) => {
        func(getValue(name, type));
        ids.push(settings.connect(`changed::${name}`, () => func(getValue(name, type))));
    });
    return ids;
};

export default class WiggleExtension extends Extension {
    _onCheckIntervalChange(interval) {
        if (this._checkTimeoutId) {
            GLib.Source.remove(this._checkTimeoutId);
            this._checkTimeoutId = 0;
        }

        this._checkTimeoutId = GLib.timeout_add(
            GLib.PRIORITY_DEFAULT,
            Math.max(10, interval),
            () => {
                if (this._checkCursorHiddenByProgram())
                    return GLib.SOURCE_CONTINUE;

                if (this._history.check()) {
                    if (!this._effect.isWiggling) {
                        const {x, y} = this._history.lastCoords;
                        this._effect.move(x, y);
                        this._effect.magnify();
                    }
                } else if (this._effect.isWiggling) {
                    this._effect.unmagnify();
                }
                return GLib.SOURCE_CONTINUE;
            }
        );
    }

    _checkCursorHiddenByProgram() {
        // Different programs might use other methods to hide the cursor, so
        // this check should contain more conditions in the future.
        if (!this._effect.cursor.sprite) {
            if (!this._isHiddenByProgram) {
                this._togglePointerWatcher(false);
                this._isHiddenByProgram = true;
            }
            return true;
        } else if (this._isHiddenByProgram) {
            this._togglePointerWatcher(true);
            this._isHiddenByProgram = false;
        }
        return false;
    }

    _onDrawIntervalChange(interval) {
        this._drawInterval = Math.max(1, interval);
    }

    // GNOME Shell 51 no longer ships `ui/pointerWatcher.js`; the cursor
    // tracker's "position-invalidated" signal is the replacement (the shell's
    // own magnifier uses exactly this signal). Sampling is coalesced to at
    // most one update per draw interval so fast pointer movement cannot flood
    // the main loop with timers.
    _onPointerPositionInvalidated() {
        if (!this._watchEnabled || this._sampleTimeoutId)
            return;

        this._sampleTimeoutId = GLib.timeout_add(
            GLib.PRIORITY_DEFAULT,
            this._drawInterval,
            () => {
                this._sampleTimeoutId = 0;
                if (!this._watchEnabled)
                    return GLib.SOURCE_REMOVE;

                const [x, y] = global.get_pointer();
                this._history.push(x, y);
                if (this._effect.isWiggling)
                    this._effect.move(x, y);
                return GLib.SOURCE_REMOVE;
            }
        );
    }

    _togglePointerWatcher(state) {
        this._watchEnabled = state;

        if (!state) {
            if (this._sampleTimeoutId) {
                GLib.Source.remove(this._sampleTimeoutId);
                this._sampleTimeoutId = 0;
            }
            if (this._pointerPositionId) {
                this._cursorTracker.disconnect(this._pointerPositionId);
                this._pointerPositionId = 0;
            }
            if (this._effect.isWiggling)
                this._effect.unmagnify();
            this._history.clear();
            return;
        }

        if (!this._pointerPositionId) {
            this._pointerPositionId = this._cursorTracker.connect(
                'position-invalidated',
                () => this._onPointerPositionInvalidated()
            );
        }
    }

    enable() {
        this._cursorTracker = global.backend.get_cursor_tracker();
        this._history = new History();
        this._effect = new Effect();
        this._settings = this.getSettings();

        this._checkTimeoutId = 0;
        this._sampleTimeoutId = 0;
        this._pointerPositionId = 0;
        this._drawInterval = 8;
        this._watchEnabled = false;
        this._isHiddenByProgram = false;

        this._settingsIds = initSettings(this._settings, [
            [Field.HIDE, 'b', (r) => {this._effect.isHidden = r}],
            [Field.SIZE, 'i', (r) => {this._effect.cursorSize = r}],
            [Field.PATH, 's', (r) => {this._effect.cursorPath = r}],
            [Field.MAGN, 'i', (r) => {this._effect.magnifyDuration = r}],
            [Field.UMGN, 'i', (r) => {this._effect.unmagnifyDuration = r}],
            [Field.DLAY, 'i', (r) => {this._effect.unmagnifyDelay = r}],

            [Field.SAMP, 'i', (r) => {this._history.sampleSize = r}],
            [Field.RADI, 'i', (r) => {this._history.radiansThreshold = r}],
            [Field.DIST, 'i', (r) => {this._history.distanceThreshold = r}],
            [Field.CHCK, 'i', (r) => this._onCheckIntervalChange(r)],
            [Field.DRAW, 'i', (r) => this._onDrawIntervalChange(r)],
        ]);

        this._togglePointerWatcher(true);
    }

    disable() {
        if (this._checkTimeoutId) {
            GLib.Source.remove(this._checkTimeoutId);
            this._checkTimeoutId = 0;
        }

        this._togglePointerWatcher(false);

        if (this._settingsIds) {
            this._settingsIds.forEach((id) => this._settings.disconnect(id));
            this._settingsIds = [];
        }

        this._effect.destroy();
        this._effect = null;
        this._cursorTracker = null;
        this._history = null;
        this._settings = null;
    }
}
