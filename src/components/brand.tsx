import Image from "next/image";

export function Brand() {
  return <div className="brand" aria-label="HUHI Energy">
    <Image className="brand-mark" src="/brand/huhi-emblem.png" width={42} height={42} alt="" priority />
    <div className="brand-name">HUHI<span>Energy</span></div>
  </div>;
}
