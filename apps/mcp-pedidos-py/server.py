import os
import json
import asyncio
import psycopg
from mcp.server import Server
from mcp.server.stdio import stdio_server
from mcp.types import Tool, TextContent

PGHOST = os.getenv("PGHOST", "localhost")
PGPORT = int(os.getenv("PGPORT", "5432"))
PGDATABASE = os.getenv("PGDATABASE", "mcpdb")
PGUSER = os.getenv("PGUSER", "mcp")
PGPASSWORD = os.getenv("PGPASSWORD", "mcp")


def get_conn():
    return psycopg.connect(
        host=PGHOST, port=PGPORT, dbname=PGDATABASE, user=PGUSER, password=PGPASSWORD
    )


server = Server("mcp-pedidos")


@server.list_tools()
async def list_tools() -> list[Tool]:
    return [
        Tool(
            name="pedidos_crear",
            description="Crea un nuevo pedido y devuelve el ID",
            inputSchema={
                "type": "object",
                "properties": {
                    "cliente": {"type": "string"},
                    "monto": {"type": "number"},
                },
                "required": ["cliente", "monto"],
            },
        ),
        Tool(
            name="pedidos_estado_por_id",
            description="Devuelve el estado del pedido por ID",
            inputSchema={
                "type": "object",
                "properties": {"id": {"type": "integer"}},
                "required": ["id"],
            },
        ),
    ]


@server.call_tool()
async def call_tool(name: str, arguments: dict):
    if name == "pedidos_crear":
        try:
            cliente = arguments["cliente"]
            monto = arguments["monto"]
            with get_conn() as conn, conn.cursor() as cur:
                cur.execute(
                    "INSERT INTO pedidos (cliente, monto) VALUES (%s, %s) RETURNING id",
                    (cliente, monto),
                )
                new_id = cur.fetchone()[0]
                conn.commit()
                result = {"ok": True, "id": new_id}
                return [TextContent(type="text", text=json.dumps(result))], result
        except Exception as e:
            result = {"ok": False, "error": str(e)}
            return [TextContent(type="text", text=json.dumps(result))], result

    elif name == "pedidos_estado_por_id":
        try:
            pedido_id = arguments["id"]
            with get_conn() as conn, conn.cursor() as cur:
                cur.execute("SELECT estado FROM pedidos WHERE id=%s", (pedido_id,))
                row = cur.fetchone()
                if not row:
                    result = {"ok": False, "error": "Pedido no encontrado"}
                    return [TextContent(type="text", text=json.dumps(result))], result
                result = {"ok": True, "estado": row[0]}
                return [TextContent(type="text", text=json.dumps(result))], result
        except Exception as e:
            result = {"ok": False, "error": str(e)}
            return [TextContent(type="text", text=json.dumps(result))], result

    else:
        raise ValueError(f"Unknown tool: {name}")


async def main():
    async with stdio_server() as (read_stream, write_stream):
        await server.run(
            read_stream, write_stream, server.create_initialization_options()
        )


if __name__ == "__main__":
    asyncio.run(main())
