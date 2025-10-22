import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import pg from 'pg';

const { Pool } = pg;
const pool = new Pool({
  host: process.env.PGHOST || 'localhost',
  port: +(process.env.PGPORT || 5432),
  database: process.env.PGDATABASE || 'mcpdb',
  user: process.env.PGUSER || 'mcp',
  password: process.env.PGPASSWORD || 'mcp',
});

const server = new McpServer({ name: 'mcp-ventas', version: '0.1.0' });

// Tool: ventas_total_mes_anterior
server.registerTool(
  'ventas_total_mes_anterior',
  {
    title: 'Total de ventas del mes anterior',
    description: 'Retorna la suma de ventas del mes anterior',
    inputSchema: {},
    outputSchema: { total: z.number() }
  },
  async () => {
    const q = `
      SELECT COALESCE(SUM(monto),0) AS total
      FROM ventas
      WHERE date_trunc('month', fecha) = date_trunc('month', CURRENT_DATE - INTERVAL '1 month');
    `;
    const { rows } = await pool.query(q);
    const output = { total: Number(rows[0]?.total || 0) };
    return {
      content: [{ type: 'text', text: JSON.stringify(output) }],
      structuredContent: output,
    };
  }
);

// Tool: ventas_por_dia?n=30
server.registerTool(
  'ventas_por_dia',
  {
    title: 'Serie de ventas por día',
    description: 'Devuelve la serie diaria de los últimos n días (por defecto 30)',
    inputSchema: { n: z.number().int().min(1).max(120).default(30) },
    outputSchema: { series: z.array(z.object({ fecha: z.string(), total: z.number() })) }
  },
  async ({ n = 30 }) => {
    const q = `
      SELECT fecha::date AS fecha, COALESCE(SUM(monto),0) AS total
      FROM ventas
      WHERE fecha >= CURRENT_DATE - INTERVAL '${n} day'
      GROUP BY 1
      ORDER BY 1;
    `;
    const { rows } = await pool.query(q);
    const series = rows.map(r => ({ fecha: String(r.fecha), total: Number(r.total) }));
    const output = { series };
    return {
      content: [{ type: 'text', text: JSON.stringify(output) }],
      structuredContent: output,
    };
  }
);

// STDIO transport (sin logs a stdout)
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch(err => {
  console.error('[mcp-ventas] fatal:', err);
  process.exit(1);
});
