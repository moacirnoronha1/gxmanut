# Project rules

- Stock request (pedidos de estoque) state changes go through the SQL functions (`criar_pedido_estoque`, `analisar_pedido_estoque`, `andamento_pedido_estoque`, `tratar_falta_item_pedido`, `entregar_pedido_estoque`, `receber_itens_pedido_estoque`), never direct table updates from the client. Why: each step moves stock, reservations, OS cost and history atomically.
- Pure quantity/status rules for stock requests live in `src/lib/estoque-pedidos.ts` with tests beside it. Why: the same rule (pending = to buy − received) feeds lists and indicators.

<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->
