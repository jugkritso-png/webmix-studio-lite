import MCR from 'monocart-coverage-reports';
import { coverageOn, coverageOptions } from './coverage';

export default async function globalSetup(): Promise<void> {
  if (coverageOn) await MCR(coverageOptions).cleanCache();
}
