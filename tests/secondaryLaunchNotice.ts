import { expect, onTestFinished } from 'vitest';
import { screen } from '@testing-library/react';
import { clearAuthToken, setAuthToken } from '../src/api/authToken.js';
import { JOB_VISIBILITY_LINE } from '../src/board/jobVisibility.js';

export function asTeam(): void {
  setAuthToken('team-test-fixture');
  onTestFinished(clearAuthToken);
}

export function expectNoJobNotice(): void {
  expect(screen.queryByText(JOB_VISIBILITY_LINE)).toBeNull();
}

export function expectJobNoticeBefore(action: HTMLElement): void {
  const notice = screen.getByText(JOB_VISIBILITY_LINE);
  expect(notice).toBeVisible();
  expect(notice.compareDocumentPosition(action) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
}
