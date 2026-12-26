/* eslint-disable @next/next/no-img-element */

type SecondHomeLogoProps = {
  className?: string;
  label?: string;
  decorative?: boolean;
};

export function SecondHomeLogo({
  className = "h-11 w-11",
  label = "Second Home logo",
  decorative = false,
}: SecondHomeLogoProps) {
  return (
    <img
      src="/images/second-home-logo.png"
      alt={decorative ? "" : label}
      aria-hidden={decorative ? true : undefined}
      width={44}
      height={44}
      className={`${className} object-contain`}
    />
  );
}
