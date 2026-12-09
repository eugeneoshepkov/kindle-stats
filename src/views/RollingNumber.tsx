/** Digits that roll into place like an odometer (styled and animated in wrapped.css). `delay` (ms) holds the roll back. */
export function RollingNumber({ value, delay = 0 }: { value: string; delay?: number }) {
  return (
    <>
      <span className="visually-hidden">{value}</span>
      <span className="wrapped-number" aria-hidden="true">
        {Array.from(value, (character, index) => {
          if (!/\d/.test(character)) return character;
          const digit = Number(character);
          return (
            <span className="wrapped-digit" key={index}>
              <span className="wrapped-reel" style={{ animationDelay: `${delay + index * 140}ms` }}>
                {[3, 2, 1, 0].map((offset) => <span key={offset}>{(digit + 10 - offset) % 10}</span>)}
              </span>
            </span>
          );
        })}
      </span>
    </>
  );
}
