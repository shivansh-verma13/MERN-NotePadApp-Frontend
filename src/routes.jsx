import React from "react";
import App from "./components/App";
import LandingPage from "./components/LandingPage";
import SignUp from "./components/SignUp";
import MeetingExportPilot from "./components/MeetingExportPilot";
import EmailRecoveryPage from "./components/EmailRecovery";
import Privacy from "./components/Privacy";
import Contact from "./components/Contact";
import Inbox from "./components/Inbox";

// Share the production route table with integration tests; authentication stays
// in the existing provider and screens rather than a second test-only guard.
export const routes = [
  { path: "/", element: <LandingPage /> },
  { path: "/notes", element: <App /> },
  { path: "/auth", element: <SignUp /> },
  { path: "/privacy", element: <Privacy /> },
  { path: "/contact", element: <Contact /> },
  { path: "/inbox", element: <Inbox /> },
  { path: "/account/recovery", element: <EmailRecoveryPage /> },
  { path: "/export/meeting", element: <MeetingExportPilot meetingOrigin="https://videomeeet.netlify.app" /> },
  { path: "/*", element: <LandingPage /> },
];
