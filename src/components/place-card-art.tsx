import Image from "next/image";

export function DefaultEntityArt({
  type,
  className,
}: {
  type: "brand" | "brewery" | "shop";
  className: string;
}) {
  return (
    <Image
      src={`/header-icons/${type}.png`}
      alt=""
      width={48}
      height={48}
      unoptimized
      className={className}
    />
  );
}

export function PlaceCardArt({
  type,
  className = "brand-card-art place-card-art",
}: {
  type: "brewery" | "shop";
  className?: string;
}) {
  return <DefaultEntityArt type={type} className={className} />;
}
