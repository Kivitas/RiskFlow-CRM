import {
  differenceInCalendarDays,
  format,
  isAfter,
  isBefore,
  isValid,
  parseISO,
  startOfDay,
} from 'date-fns';

const DATE_ONLY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Safely parses a date value into a valid local Date object, or returns null.
 * - Handles Date instances, numeric timestamps, `YYYY-MM-DD` strings in local time
 *   (preventing UTC-midnight off-by-one shifts in negative-UTC timezones), and ISO strings.
 *
 * @param {Date|number|string|null|undefined} value
 * @returns {Date|null}
 */
export function safeParseDate(value) {
  if (value == null || value === '' || typeof value === 'boolean') {
    return null;
  }

  if (value instanceof Date) {
    return isValid(value) ? new Date(value.getTime()) : null;
  }

  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      return null;
    }
    const date = new Date(value);
    return isValid(date) ? date : null;
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) {
      return null;
    }

    const match = DATE_ONLY_PATTERN.exec(trimmed);
    if (match) {
      const year = Number(match[1]);
      const month = Number(match[2]);
      const day = Number(match[3]);
      const localDate = new Date(year, month - 1, day);
      if (
        isValid(localDate) &&
        localDate.getFullYear() === year &&
        localDate.getMonth() === month - 1 &&
        localDate.getDate() === day
      ) {
        return localDate;
      }
      return null;
    }

    const parsed = parseISO(trimmed);
    return isValid(parsed) ? parsed : null;
  }

  return null;
}

/**
 * Formats a date value using date-fns `format()`, returning `fallback` when invalid.
 *
 * @param {Date|number|string|null|undefined} value
 * @param {string} [pattern='MMM d, yyyy']
 * @param {string} [fallback='-']
 * @returns {string}
 */
export function safeFormatDate(value, pattern = 'MMM d, yyyy', fallback = '-') {
  const parsed = safeParseDate(value);
  if (!parsed) {
    return fallback;
  }
  return format(parsed, pattern);
}

/**
 * Checks whether `value` falls inclusively between `start` and `end`.
 * Returns `false` if `value` does not parse to a valid Date (avoiding the
 * `!isBefore(InvalidDate, start) === true` pitfall).
 *
 * @param {Date|number|string|null|undefined} value
 * @param {Date|number|string|null|undefined} start
 * @param {Date|number|string|null|undefined} end
 * @returns {boolean}
 */
export function isWithinDateRange(value, start, end) {
  const date = safeParseDate(value);
  if (!date) {
    return false;
  }

  const startDate = start != null && start !== '' ? safeParseDate(start) : null;
  if (start != null && start !== '' && !startDate) {
    return false;
  }

  const endDate = end != null && end !== '' ? safeParseDate(end) : null;
  if (end != null && end !== '' && !endDate) {
    return false;
  }

  if (startDate && isBefore(date, startDate)) {
    return false;
  }
  if (endDate && isAfter(date, endDate)) {
    return false;
  }
  return true;
}

/**
 * Returns the integer number of calendar days elapsed from `value` to `reference`
 * (positive when `value` is in the past, 0 for same day, negative when in the future),
 * or `null` if either date is invalid.
 *
 * @param {Date|number|string|null|undefined} value
 * @param {Date|number|string} [reference=new Date()]
 * @returns {number|null}
 */
export function getDaysSince(value, reference = new Date()) {
  const date = safeParseDate(value);
  const refDate = safeParseDate(reference);
  if (!date || !refDate) {
    return null;
  }
  return differenceInCalendarDays(startOfDay(refDate), startOfDay(date));
}

/**
 * Returns `true` if `value` is a valid date strictly before the start of the `reference` day.
 *
 * @param {Date|number|string|null|undefined} value
 * @param {Date|number|string} [reference=new Date()]
 * @returns {boolean}
 */
export function isDateOverdue(value, reference = new Date()) {
  const date = safeParseDate(value);
  const refDate = safeParseDate(reference);
  if (!date || !refDate) {
    return false;
  }
  return isBefore(date, startOfDay(refDate));
}
