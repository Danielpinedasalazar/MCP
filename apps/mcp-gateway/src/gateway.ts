import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import path from 'path';
import { fileURLToPath } from 'url';
import { z } from 'zod';

const V_PREFIX = 'ventas_';
const P_PREFIX = 'pedidos_';

// __dirname para ESM
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ROOT = carpeta raíz del repo (…/MCP), partiendo de …/apps/mcp-gateway/dist
const ROOT = path.resolve(__dirname, '..', '..', '..');

const ventasJs = path.join(ROOT, 'apps', 'mcp-ventas-node', 'dist', 'index.js');
const pedidosPy = path.join(ROOT, 'apps', 'mcp-pedidos-py', 'server.py');
const PYTHON = path.join(ROOT, 'apps', 'mcp-pedidos-py', '.venv', 'bin', 'python');

// util: timeout a promesas
async function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  let t: ReturnType<typeof setTimeout>;
  const timeout = new Promise<T>((_, rej) => {
    t = setTimeout(() => rej(new Error(`Timeout ${label} (${ms}ms)`)), ms);
  });
  try {
    return await Promise.race([p, timeout]);
  } finally {
    clearTimeout(t!);
  }
}

// conexión a hijos (STDIO)
function connectChild(name: string, command: string, args: string[]) {
  // CRÍTICO: Pasar las variables de entorno de PostgreSQL a los procesos hijo
  const env = {
    ...process.env,
    PGHOST: process.env.PGHOST || 'localhost',
    PGPORT: process.env.PGPORT || '5430',
    PGDATABASE: process.env.PGDATABASE || 'mcpdb',
    PGUSER: process.env.PGUSER || 'mcp',
    PGPASSWORD: process.env.PGPASSWORD || 'mcp',
  };

  const transport = new StdioClientTransport({ command, args, env });
  const client = new Client({ name: `${name}-client`, version: '0.1.0' });
  return {
    client,
    async start() {
      await client.connect(transport);
      return client;
    },
    async callTool(tool: string, args: Record<string, any>) {
      const result = await withTimeout(
        client.callTool({ name: tool, arguments: args }),
        5000,
        tool
      );

      // El resultado del cliente MCP ya viene en el formato correcto
      // Solo necesitamos asegurarnos de que tenga content y structuredContent
      return result as any;
    },
  };
}

const ventas = connectChild('ventas', 'node', [ventasJs]);
const pedidos = connectChild('pedidos', PYTHON, [pedidosPy]);

const server = new McpServer({ name: 'mcp-gateway', version: '0.1.0' });

// catálogo proxy
server.registerTool(
  `${V_PREFIX}ventas_total_mes_anterior`,
  {
    title: 'Proxy: total ventas mes anterior',
    description: 'Delegado a mcp-ventas',
    inputSchema: {},
    outputSchema: { total: z.number() },
  },
  async () => await ventas.callTool('ventas_total_mes_anterior', {})
);

server.registerTool(
  `${V_PREFIX}ventas_por_dia`,
  {
    title: 'Proxy: serie ventas por día',
    description: 'Delegado a mcp-ventas',
    inputSchema: { n: z.number().int().min(1).max(120).default(30) },
    outputSchema: { series: z.array(z.object({ fecha: z.string(), total: z.number() })) },
  },
  async ({ n = 30 }) => await ventas.callTool('ventas_por_dia', { n })
);

server.registerTool(
  `${P_PREFIX}pedidos_crear`,
  {
    title: 'Proxy: crear pedido',
    description: 'Delegado a mcp-pedidos',
    inputSchema: { cliente: z.string(), monto: z.number() },
    outputSchema: { ok: z.boolean(), id: z.number().optional(), error: z.string().optional() },
  },
  async ({ cliente, monto }) => await pedidos.callTool('pedidos_crear', { cliente, monto })
);

server.registerTool(
  `${P_PREFIX}pedidos_estado_por_id`,
  {
    title: 'Proxy: estado pedido por ID',
    description: 'Delegado a mcp-pedidos',
    inputSchema: { id: z.number().int() },
    outputSchema: { ok: z.boolean(), estado: z.string().optional(), error: z.string().optional() },
  },
  async ({ id }) => await pedidos.callTool('pedidos_estado_por_id', { id })
);

// stdio hacia Claude
async function main() {
  // credenciales PG heredadas (o defaults)
  process.env.PGHOST = process.env.PGHOST || 'localhost';
  process.env.PGPORT = process.env.PGPORT || '5430';
  process.env.PGDATABASE = process.env.PGDATABASE || 'mcpdb';
  process.env.PGUSER = process.env.PGUSER || 'mcp';
  process.env.PGPASSWORD = process.env.PGPASSWORD || 'mcp';

  await Promise.all([ventas.start(), pedidos.start()]);
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error('[gateway] fatal:', err);
  process.exit(1);
});
