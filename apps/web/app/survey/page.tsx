import type { Metadata } from "next";
import { SurveyClient } from "./survey-client";

export const metadata: Metadata = { title: "Survey" };

export default function SurveyPage() {
  return (
    <div className="survey-screen">
      <h1>Field survey</h1>
      <p className="intro">Take a photo and record the usable walking width at a fixed survey point.</p>
      <SurveyClient />
    </div>
  );
}
