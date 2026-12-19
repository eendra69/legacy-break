/** Test hooks are for development and for QA runs of a release build (`?qa`); players never get them. */
export const QA = import.meta.env.DEV || new URLSearchParams(location.search).has('qa');
