import type { Metadata } from "next";
import { PhoneCheck } from "./PhoneCheck";

export const metadata: Metadata = { title: "내 폰 확인 · 킥도사" };

export default function PhoneCheckPage() {
  return <PhoneCheck />;
}
