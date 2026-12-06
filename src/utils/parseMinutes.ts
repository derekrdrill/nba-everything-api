const parseMinutes = (min: unknown): number => {
  if (typeof min === 'number') {
    return Number.isFinite(min) ? min : 0;
  }

  if (typeof min !== 'string') {
    return 0;
  }

  const value = min.trim();
  if (!value) {
    return 0;
  }

  if (!value.includes(':')) {
    const wholeMinutes = Number(value);
    return Number.isFinite(wholeMinutes) ? wholeMinutes : 0;
  }

  const [minutesPart, secondsPart] = value.split(':');
  const minutes = Number(minutesPart);
  const seconds = Number(secondsPart);

  if (!Number.isFinite(minutes) || !Number.isFinite(seconds)) {
    return 0;
  }

  return minutes + seconds / 60;
};

const toStatNumber = (value: unknown): number =>
  typeof value === 'string' && value.includes(':') ? parseMinutes(value) : Number(value);

export { parseMinutes, toStatNumber };
