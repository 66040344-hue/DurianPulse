"use client";
import { useEffect, useState } from "react";

/** จอมือถือ (ตรงกับ @media (max-width: 640px) ใน globals.css) */
const PHONE = "(max-width: 640px)";

export function usePhone() {
  const [phone, setPhone] = useState(() => typeof window !== "undefined" && window.matchMedia(PHONE).matches);
  useEffect(() => {
    const m = window.matchMedia(PHONE);
    const on = () => setPhone(m.matches);
    on();
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return phone;
}
