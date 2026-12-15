import { lazy, Suspense } from "react";
import { createBrowserRouter, Link, RouterProvider } from "react-router-dom";

import { Button } from "@/components/ui/button";
import { EmptyState, Spinner } from "@/components/ui/feedback";
import { DashboardPage } from "@/features/dashboard/DashboardPage";

import { PublicOnly, RequireAuth } from "./RequireAuth";

// PDF.js is large: load the viewer (and pdfjs) only when a document is opened.
const ViewerPage = lazy(() =>
  import("@/features/viewer/ViewerPage").then((m) => ({ default: m.ViewerPage })),
);
// Share links: the guest viewer pulls in pdfjs, so load it on demand too.
const SharePage = lazy(() =>
  import("@/features/sharing/SharePage").then((m) => ({ default: m.SharePage })),
);
// Form libraries (zod, react-hook-form) are only needed on the auth pages.
const auth = () => import("@/features/auth/pages");
const LoginPage = lazy(() => auth().then((m) => ({ default: m.LoginPage })));
const RegisterPage = lazy(() => auth().then((m) => ({ default: m.RegisterPage })));
const ForgotPasswordPage = lazy(() => auth().then((m) => ({ default: m.ForgotPasswordPage })));
const ResetPasswordPage = lazy(() => auth().then((m) => ({ default: m.ResetPasswordPage })));
const VerifyEmailPage = lazy(() => auth().then((m) => ({ default: m.VerifyEmailPage })));

function page(element: React.ReactNode) {
  return <Suspense fallback={<Loading />}>{element}</Suspense>;
}

function Loading() {
  return (
    <div className="flex h-full items-center justify-center">
      <Spinner />
    </div>
  );
}

function NotFound() {
  return (
    <EmptyState
      title="Page not found"
      action={
        <Button asChild variant="outline">
          <Link to="/">Go to your files</Link>
        </Button>
      }
    />
  );
}

export const routes = [
  {
    element: <PublicOnly />,
    children: [
      { path: "/login", element: page(<LoginPage />) },
      { path: "/register", element: page(<RegisterPage />) },
      { path: "/forgot-password", element: page(<ForgotPasswordPage />) },
    ],
  },
  // Token links work whether or not someone is signed in.
  { path: "/reset-password", element: page(<ResetPasswordPage />) },
  { path: "/verify-email", element: page(<VerifyEmailPage />) },
  { path: "/s", element: page(<SharePage />) },
  {
    element: <RequireAuth />,
    children: [
      { path: "/", element: <DashboardPage /> },
      { path: "/trash", element: <DashboardPage trashed /> },
      {
        path: "/d/:documentId",
        element: page(<ViewerPage />),
      },
    ],
  },
  { path: "*", element: <NotFound /> },
];

const router = createBrowserRouter(routes);

export function App() {
  return <RouterProvider router={router} />;
}
