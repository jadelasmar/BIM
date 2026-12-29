import { useEffect, useState } from "react";
import { SNOW_CHANGE_EVENT, snowEnabled } from "../utils/snow";

export function useSnow() {
  const [enabled, setEnabled] = useState(snowEnabled);

  useEffect(() => {
    const onChange = (event) => setEnabled(event.detail);
    document.addEventListener(SNOW_CHANGE_EVENT, onChange);
    return () => document.removeEventListener(SNOW_CHANGE_EVENT, onChange);
  }, []);

  return enabled;
}
