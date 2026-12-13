'use strict';

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Graphene from 'gi://Graphene';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import Cursor from './cursor.js';

const [MODULE_PATH] = GLib.filename_from_uri(import.meta.url);
const DEFAULT_CURSOR_PATH =
    GLib.build_filenamev([GLib.path_get_dirname(MODULE_PATH), 'icons', 'cursor.svg']);

export default class Effect extends St.Icon {
    static {
        GObject.registerClass(this);
    }

    constructor() {
        super();
        this.isHidden = true;
        this.magnifyDuration = 250;
        this.unmagnifyDuration = 150;
        this.unmagnifyDelay = 0;
        this.isWiggling = false;
        this._isInTransition = false;
        this._unmagnifyDelayId = 0;

        this.cursor = new Cursor();
        [this._hotX, this._hotY] = this.cursor.hot;

        // The sprite texture is in physical pixels; `icon_size` is in logical
        // pixels. `_spriteWidth` is used for the hotspot fraction and the
        // position offset, `_baseScale` starts the effect at the real cursor
        // size so the very first magnify animates instead of popping in.
        const sprite = this.cursor.sprite;
        this._spriteWidth = sprite ? sprite.get_width() : 24 * this.cursor.scale;
        this._ratio = 1;
        this._baseScale = 1;

        this._pivot = new Graphene.Point({
            x: this._hotX / this._spriteWidth,
            y: this._hotY / this._spriteWidth,
        });
    }

    set cursorSize(size) {
        if (!size)
            return;
        this.icon_size = size;
        this._ratio = size / this._spriteWidth;
        this._baseScale = 1 / (this._ratio * this.cursor.scale);
        if (!this.isWiggling)
            this.set_scale(this._baseScale, this._baseScale);
    }

    set cursorPath(path) {
        this.gicon = Gio.Icon.new_for_string(path || DEFAULT_CURSOR_PATH);
    }

    move(x, y) {
        this.set_position(x - this._hotX * this._ratio, y - this._hotY * this._ratio);
    }

    _cancelUnmagnify() {
        if (this._unmagnifyDelayId) {
            GLib.Source.remove(this._unmagnifyDelayId);
            this._unmagnifyDelayId = 0;
        }
        this._isInTransition = false;
    }

    magnify() {
        // A pending unmagnify (or one already animating) would otherwise race
        // with the new magnify animation and leave the effect stuck small.
        this._cancelUnmagnify();

        this.isWiggling = true;
        Main.uiGroup.add_child(this);
        if (this.isHidden)
            this.cursor.hide();

        this.remove_all_transitions();
        this.ease({
            duration: this.magnifyDuration,
            mode: Clutter.AnimationMode.EASE_IN_QUAD,
            scale_x: 1.0,
            scale_y: 1.0,
            pivot_point: this._pivot,
        });
    }

    unmagnify() {
        if (this._isInTransition || !this.isWiggling)
            return;

        this._isInTransition = true;
        this._unmagnifyDelayId = GLib.timeout_add(
            GLib.PRIORITY_DEFAULT,
            Math.max(0, this.unmagnifyDelay),
            () => {
                this._unmagnifyDelayId = 0;
                this.remove_all_transitions();
                this.ease({
                    duration: this.unmagnifyDuration,
                    mode: Clutter.AnimationMode.EASE_OUT_QUAD,
                    scale_x: this._baseScale,
                    scale_y: this._baseScale,
                    pivot_point: this._pivot,
                    onComplete: () => {
                        this.isWiggling = false;
                        this._isInTransition = false;
                        if (this.get_parent() === Main.uiGroup)
                            Main.uiGroup.remove_child(this);
                        // Unconditional: `hide-cursor` may have been turned off
                        // while the effect was on screen.
                        this.cursor.show();
                    },
                });
                return GLib.SOURCE_REMOVE;
            }
        );
    }

    destroy() {
        // Make sure the real cursor is never left hidden if the extension is
        // disabled while the effect is on screen.
        this._cancelUnmagnify();
        this.remove_all_transitions();
        if (this.get_parent())
            this.get_parent().remove_child(this);
        this.cursor.show();
        this.isWiggling = false;

        super.destroy();
    }
}
