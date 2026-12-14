import { deployment } from './security/deployment';

const rules = deployment('site', process.env);
export const config = {
  installCommand: 'npm ci',
  buildCommand: 'npm run build:site',
  outputDirectory: 'dist-site',
  relatedProjects: [], // Add the editor's project ID after provisioning.
  headers: rules.headers,
  trailingSlash: true,
};
