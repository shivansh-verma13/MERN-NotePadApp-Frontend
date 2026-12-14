import React from "react";
import { createRoot } from "react-dom/client";
import { createNotesRoutes } from "./routes";
import { createBrowserRouter, RouterProvider } from "react-router-dom";
import { AuthProvider } from "./context/AuthContext";
import "./button-feedback.css";

const meetingOrigin = import.meta.env.DEV ? import.meta.env.VITE_NOTES_EXPORT_MEETING_ORIGIN : null;
const router = createBrowserRouter(createNotesRoutes({meetingExport:meetingOrigin ? {meetingOrigin} : undefined}));

const root = createRoot(document.getElementById("root"));

root.render(
  <React.StrictMode>
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>
  </React.StrictMode>
);
