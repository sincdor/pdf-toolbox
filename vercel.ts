import { deployment } from './src/main/webui/security/deployment';

const rules = deployment('app', process.env);
export const config = {
  installCommand: 'npm ci',
  buildCommand: 'npm run build:app',
  outputDirectory: 'src/main/webui/dist',
  relatedProjects: [], // Add the public site's project ID after provisioning.
  headers: rules.headers,
};
