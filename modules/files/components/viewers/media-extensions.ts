// Kept apart from file-viewer.tsx so the file grid can use them without
// pulling every viewer into its bundle.
export const VIDEO_EXTS = new Set(["mp4", "webm", "mov", "m4v", "mkv", "ogv", "avi", "wmv", "flv", "m2ts", "mts", "mpg", "mpeg", "3gp", "vob"]);
export const AUDIO_EXTS = new Set(["mp3", "wav", "ogg", "oga", "m4a", "flac", "aac", "opus", "weba", "aif", "aiff", "wma", "ape", "wv", "mka", "caf", "dsf", "alac"]);
