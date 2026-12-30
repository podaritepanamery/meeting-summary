/** Какие записи принимаем. Файл лёгкий: его читает и страница, и worker. */

/** Значение атрибута accept для выбора записи. */
export const MEDIA_ACCEPT = "audio/*,video/*,.mp3,.m4a,.wav,.ogg,.oga,.opus,.webm,.mp4,.mov,.mkv,.aac,.flac";

const KNOWN_EXTENSION = /\.(mp3|m4a|wav|ogg|oga|opus|webm|mp4|mov|mkv|aac|flac)$/i;
const KNOWN_TYPE =
  /^(audio|video)\/(mpeg|mp3|mp4|x-m4a|m4a|aac|aacp|wav|wave|x-wav|vnd\.wave|ogg|opus|webm|flac|x-flac|quicktime|matroska|x-matroska)(;|$)/i;

/** Похоже ли это на аудио или видео (по типу и расширению). Содержимое не читает. */
export function isMediaFile(file: { name: string; type: string }): boolean {
  return /^(audio|video)\//.test(file.type) || KNOWN_EXTENSION.test(file.name);
}

/**
 * Умеем ли мы такой тип в принципе. Нужен, чтобы отличить «файл повреждён» от «тип не поддерживается»,
 * когда содержимое прочитать не удалось. У куска без имени и типа (Blob) считаем, что умеем.
 */
export function isKnownFormat(file: Blob): boolean {
  const name = "name" in file && typeof file.name === "string" ? file.name : "";
  if (!name && !file.type) return true;
  return KNOWN_EXTENSION.test(name) || KNOWN_TYPE.test(file.type);
}
