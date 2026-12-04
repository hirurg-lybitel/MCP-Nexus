import type { NextConfig } from 'next';
import './load-env';

const nextConfig: NextConfig = {
  serverExternalPackages: [
    '@mcp-nexus/db-firebird',
    'node-firebird-driver',
    'node-firebird-driver-native',
    'node-firebird-native-api',
  ],
};

export default nextConfig;
