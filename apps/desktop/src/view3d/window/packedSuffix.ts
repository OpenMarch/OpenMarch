/**
 * Ends the names of the files the web build packs with gzip. Not ".gz": some servers send those
 * as already unpacked by the browser (`Content-Encoding: gzip`), and others don't.
 */
export const PACKED_SUFFIX = ".gzip";
