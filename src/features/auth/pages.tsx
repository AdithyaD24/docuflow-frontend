import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useRef, useState } from "react";
import { useForm, type FieldValues, type Path, type UseFormSetError } from "react-hook-form";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/feedback";
import { api, unwrap } from "@/lib/api";
import { ApiError, errorMessage } from "@/lib/problem";

import { AuthLayout, FormAlert } from "./AuthLayout";
import { Field } from "./Field";
import {
  forgotSchema,
  loginSchema,
  registerSchema,
  resetSchema,
  tokenFromHash,
  type ForgotValues,
  type LoginValues,
  type RegisterValues,
  type ResetValues,
} from "./schemas";
import { login } from "./session";
import { useAuth } from "./store";

/** Map a 422 from the API onto form fields; return a message for everything else. */
function applyServerErrors<T extends FieldValues>(
  error: unknown,
  setError: UseFormSetError<T>,
  fields: readonly Path<T>[],
): string | null {
  if (error instanceof ApiError && error.status === 422) {
    const byField = error.fieldErrors();
    let mapped = false;
    for (const f of fields) {
      const msg = byField[f === "password" && "new_password" in byField ? "new_password" : f];
      if (msg) {
        setError(f, { message: msg });
        mapped = true;
      }
    }
    if (mapped) return null;
  }
  if (error instanceof ApiError && error.status === 429) {
    return "Too many attempts. Wait a minute and try again.";
  }
  return errorMessage(error);
}

export function LoginPage() {
  const status = useAuth((s) => s.status);
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? "/";
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<LoginValues>({ resolver: zodResolver(loginSchema) });

  if (status === "authenticated") return <Navigate to={from} replace />;

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await login(values.email, values.password);
      void navigate(from, { replace: true });
    } catch (err) {
      setFormError(
        err instanceof ApiError && err.status === 401
          ? "Email or password is incorrect."
          : applyServerErrors(err, setError, ["email", "password"]),
      );
    }
  });

  return (
    <AuthLayout
      title="Sign in"
      subtitle="Welcome back to DocuFlow."
      footer={
        <>
          New here?{" "}
          <Link className="text-primary font-medium hover:underline" to="/register">
            Create an account
          </Link>
        </>
      }
    >
      <form className="space-y-4" onSubmit={onSubmit} noValidate>
        <FormAlert message={formError} />
        <Field
          label="Email"
          type="email"
          autoComplete="email"
          registration={register("email")}
          error={errors.email}
        />
        <Field
          label="Password"
          type="password"
          autoComplete="current-password"
          registration={register("password")}
          error={errors.password}
        />
        <div className="flex justify-end">
          <Link className="text-primary text-sm hover:underline" to="/forgot-password">
            Forgot password?
          </Link>
        </div>
        <Button type="submit" className="w-full" disabled={isSubmitting}>
          {isSubmitting ? <Spinner className="size-4 text-current" label="Signing in" /> : null}
          Sign in
        </Button>
      </form>
    </AuthLayout>
  );
}

export function RegisterPage() {
  const status = useAuth((s) => s.status);
  const [done, setDone] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<RegisterValues>({ resolver: zodResolver(registerSchema) });

  if (status === "authenticated") return <Navigate to="/" replace />;

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await unwrap(
        api.POST("/api/v1/auth/register", {
          body: { name: values.name, email: values.email, password: values.password },
        }),
      );
      setDone(values.email);
    } catch (err) {
      setFormError(
        err instanceof ApiError && err.status === 409
          ? "An account with this email already exists."
          : applyServerErrors(err, setError, ["name", "email", "password"]),
      );
    }
  });

  if (done) {
    return (
      <AuthLayout
        title="Check your email"
        footer={
          <Link className="text-primary hover:underline" to="/login">
            Back to sign in
          </Link>
        }
      >
        <p className="text-muted-foreground text-sm">
          We sent a verification link to <strong className="text-foreground">{done}</strong>. You
          can sign in now; verify your email to receive notifications.
        </p>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Create your account"
      footer={
        <>
          Already have an account?{" "}
          <Link className="text-primary font-medium hover:underline" to="/login">
            Sign in
          </Link>
        </>
      }
    >
      <form className="space-y-4" onSubmit={onSubmit} noValidate>
        <FormAlert message={formError} />
        <Field
          label="Name"
          autoComplete="name"
          registration={register("name")}
          error={errors.name}
        />
        <Field
          label="Email"
          type="email"
          autoComplete="email"
          registration={register("email")}
          error={errors.email}
        />
        <Field
          label="Password"
          type="password"
          autoComplete="new-password"
          registration={register("password")}
          error={errors.password}
        />
        <Field
          label="Confirm password"
          type="password"
          autoComplete="new-password"
          registration={register("confirm")}
          error={errors.confirm}
        />
        <Button type="submit" className="w-full" disabled={isSubmitting}>
          Create account
        </Button>
      </form>
    </AuthLayout>
  );
}

export function ForgotPasswordPage() {
  const [sent, setSent] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ForgotValues>({ resolver: zodResolver(forgotSchema) });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await unwrap(api.POST("/api/v1/auth/forgot-password", { body: values }));
      setSent(true);
    } catch (err) {
      setFormError(applyServerErrors(err, setError, ["email"]));
    }
  });

  return (
    <AuthLayout
      title="Reset your password"
      subtitle="We'll email you a link to choose a new one."
      footer={
        <Link className="text-primary hover:underline" to="/login">
          Back to sign in
        </Link>
      }
    >
      {sent ? (
        <FormAlert
          tone="success"
          message="If an account exists for that email, a reset link is on its way."
        />
      ) : (
        <form className="space-y-4" onSubmit={onSubmit} noValidate>
          <FormAlert message={formError} />
          <Field
            label="Email"
            type="email"
            autoComplete="email"
            registration={register("email")}
            error={errors.email}
          />
          <Button type="submit" className="w-full" disabled={isSubmitting}>
            Send reset link
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}

export function ResetPasswordPage() {
  const location = useLocation();
  const [token] = useState(() => tokenFromHash(location.hash));
  const [done, setDone] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ResetValues>({ resolver: zodResolver(resetSchema) });

  useEffect(() => {
    // Drop the token from the address bar (and from history) once read.
    if (location.hash) window.history.replaceState(null, "", location.pathname);
  }, [location.hash, location.pathname]);

  const onSubmit = handleSubmit(async (values) => {
    if (!token) return;
    setFormError(null);
    try {
      await unwrap(
        api.POST("/api/v1/auth/reset-password", { body: { token, new_password: values.password } }),
      );
      setDone(true);
    } catch (err) {
      setFormError(
        err instanceof ApiError && err.code === "invalid_token"
          ? "This reset link is invalid or has expired. Request a new one."
          : applyServerErrors(err, setError, ["password"]),
      );
    }
  });

  return (
    <AuthLayout
      title="Choose a new password"
      footer={
        <Link className="text-primary hover:underline" to="/login">
          Back to sign in
        </Link>
      }
    >
      {!token ? (
        <FormAlert message="This reset link is incomplete. Open the link from your email again." />
      ) : done ? (
        <FormAlert
          tone="success"
          message="Password changed. Every session was signed out; sign in with your new password."
        />
      ) : (
        <form className="space-y-4" onSubmit={onSubmit} noValidate>
          <FormAlert message={formError} />
          <Field
            label="New password"
            type="password"
            autoComplete="new-password"
            registration={register("password")}
            error={errors.password}
          />
          <Field
            label="Confirm password"
            type="password"
            autoComplete="new-password"
            registration={register("confirm")}
            error={errors.confirm}
          />
          <Button type="submit" className="w-full" disabled={isSubmitting}>
            Change password
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}

export function VerifyEmailPage() {
  const location = useLocation();
  const [token] = useState(() => tokenFromHash(location.hash));
  const [state, setState] = useState<"working" | "ok" | "error">(token ? "working" : "error");
  const started = useRef(false);

  useEffect(() => {
    if (location.hash) window.history.replaceState(null, "", location.pathname);
    if (!token || started.current) return;
    started.current = true;
    unwrap(api.POST("/api/v1/auth/verify-email", { body: { token } })).then(
      () => {
        setState("ok");
        const user = useAuth.getState().user;
        if (user) useAuth.getState().setUser({ ...user, email_verified: true });
      },
      () => setState("error"),
    );
  }, [token, location.hash, location.pathname]);

  return (
    <AuthLayout
      title="Verify email"
      footer={
        <Link className="text-primary hover:underline" to="/">
          Continue to DocuFlow
        </Link>
      }
    >
      {state === "working" ? <Spinner label="Verifying" /> : null}
      {state === "ok" ? <FormAlert tone="success" message="Your email is verified." /> : null}
      {state === "error" ? (
        <FormAlert message="This verification link is invalid or has expired." />
      ) : null}
    </AuthLayout>
  );
}
