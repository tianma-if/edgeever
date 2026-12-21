import { cloneElement, type MouseEvent, type ReactElement } from "react";

type Tap = { changedPointers: { offsetX: number; offsetY: number }[] };

// TouchLayer only needs taps. Native clicks exclude scroll gestures and avoid
// the legacy findDOMNode dependency of react-hammerjs on React 19.
export default function ReactHammer({ children, onTap }: {
  children: ReactElement<{ onClick?: (event: MouseEvent<HTMLElement>) => void }>;
  onTap: (event: Tap) => void;
}) {
  return cloneElement(children, {
    onClick(event) {
      const rect = event.currentTarget.getBoundingClientRect();
      onTap({ changedPointers: [{ offsetX: event.clientX - rect.left, offsetY: event.clientY - rect.top }] });
    },
  });
}
