import type { Metadata } from "next";
import { ReviewClient } from "./review-client";

export const metadata: Metadata = { title: "Review" };

export default function ReviewPage() {
  return (
    <div className="survey-screen review-screen">
      <h1>Staff portal</h1>
      <ReviewClient />
    </div>
  );
}
