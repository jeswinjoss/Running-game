/**
 * One place that decides what kind of device this is, so the game, the lobby and the world agree.
 *
 *  coarse  the PRIMARY pointer is a finger (phones, tablets)
 *  touch   the device has a touch screen at all (hybrids and touch laptops are touch but not coarse)
 *  mobile  phones / tablets, including iPads that report a fine pointer because a keyboard is attached
 *  lowEnd  little memory or few cores: starts at a lower resolution and a smaller shadow map
 *
 * Everything is feature-detected defensively: a browser that lacks one of these APIs simply gets the default.
 */
const mq = (q) => typeof matchMedia === 'function' && matchMedia(q).matches;
const nav = typeof navigator === 'undefined' ? {} : navigator;

const coarse = mq('(pointer: coarse)');
const touch = coarse || (nav.maxTouchPoints || 0) > 0 || mq('(any-pointer: coarse)');
// iPadOS 13+ pretends to be a Mac: the only tell is a Mac platform with several touch points
const ipad = nav.platform === 'MacIntel' && (nav.maxTouchPoints || 0) > 1;
const mobile = coarse || ipad || (touch && !mq('(hover: hover) and (pointer: fine)'));

const mem = nav.deviceMemory || 0;               // GB, Chromium only
const cores = nav.hardwareConcurrency || 0;
const saveData = !!nav.connection?.saveData;
const lowEnd = (mem > 0 && mem <= 4) || (cores > 0 && cores <= 4 && mobile) || saveData;

export const DEVICE = Object.freeze({ coarse, touch, mobile, lowEnd });
