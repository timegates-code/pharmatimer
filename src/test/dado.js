/** The same numbers at every run: what fails by chance is found again with its seed. */
export function dado(seme) {
  let s = seme;
  return (n) => {
    s = (s * 48271) % 2147483647;
    return s % n;
  };
}
