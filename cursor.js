'use strict';

// GNOME Shell 51 / Mutter 51 removed `Clutter.get_default_backend()` and
// `Meta.CursorTracker.set_pointer_visible()`. The supported replacements are
// `global.backend.get_cursor_tracker()` and the cursor visibility inhibitor.
//
// Mutter 51's `get_sprite()` only returns a texture while the seat allows
// unfocus (`clutter_seat_is_unfocus_inhibited()`), and
// `inhibit_cursor_visibility()` internally un-inhibits unfocus. The shell's
// own magnifier therefore pairs `seat.inhibit_unfocus()` with the visibility
// inhibitor, which keeps the sprite readable while it is hidden. This class
// mirrors that pairing.

export default class Cursor {
    constructor() {
        this._tracker = global.backend.get_cursor_tracker();
        this._hidden = false;
        this._unfocusInhibited = false;
        this._visibilityInhibited = false;
    }

    get hot() {
        return this._tracker.get_hot();
    }

    get sprite() {
        return this._tracker.get_sprite();
    }

    // `get_scale()` only exists since Mutter 51. On older versions the cursor
    // sprite is already in logical pixels, so 1 is the correct fallback.
    get scale() {
        try {
            return this._tracker.get_scale() || 1;
        } catch {
            return 1;
        }
    }

    _seat() {
        // `Clutter.get_default_backend()` is gone, but the stage context still
        // hands out the Clutter backend (this is what the shell itself uses).
        return global.stage.context.get_backend().get_default_seat();
    }

    show() {
        if (!this._hidden)
            return;
        this._hidden = false;

        // Restore visibility first so the seat's unfocus counter never drops
        // to zero (Mutter hides the sprite texture when it does).
        if (this._visibilityInhibited) {
            this._visibilityInhibited = false;
            this._tracker.uninhibit_cursor_visibility();
        } else {
            // Fallback for older Mutter versions.
            this._tracker.set_pointer_visible(true);
        }

        const seat = this._seat();
        if (this._unfocusInhibited) {
            seat.uninhibit_unfocus();
            this._unfocusInhibited = false;
        }
    }

    hide() {
        if (this._hidden)
            return;
        this._hidden = true;

        const seat = this._seat();
        if (!this._unfocusInhibited) {
            seat.inhibit_unfocus();
            this._unfocusInhibited = true;
        }

        if (this._tracker.inhibit_cursor_visibility) {
            this._visibilityInhibited = true;
            this._tracker.inhibit_cursor_visibility();
            return;
        }

        // Fallback for older Mutter versions.
        this._tracker.set_pointer_visible(false);
    }
}
