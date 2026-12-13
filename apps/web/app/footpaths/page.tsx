import type { Metadata } from "next";
import { PublicSurvey } from "../public-survey";

export const metadata: Metadata = { title: "Explore footpath data" };

export default function FootpathsPage() {
  return <PublicSurvey />;
}
