import type { Metadata } from "next";
import { AllocationClient } from "./allocation-client";

export const metadata: Metadata = { title: "Request a vending spot" };

export default function AllocationsPage() {
  return (
    <div className="survey-screen allocation-workspace">
      <h1>Vending spot requests</h1>
      <p className="intro">Staff sign in to help a consenting vendor request a spot, prepare a recommendation, and record the authority’s decision.</p>
      <AllocationClient />
    </div>
  );
}
