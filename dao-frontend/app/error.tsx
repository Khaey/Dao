'use client';

import ErrorCard, { type ErrorProps } from '../components/ErrorCard';

export default function ErrorPage(props: ErrorProps) {
  return <main className="flex min-h-screen items-center justify-center px-5 py-8"><ErrorCard {...props} /></main>;
}
