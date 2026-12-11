"""Resolve executable node paths from ComfyUI's serialized workflow."""


def walk_workflow(workflow):
    definitions = {}

    def index(graph):
        registry = graph.get('definitions')
        subgraphs = registry.get('subgraphs') if isinstance(registry, dict) else None
        for subgraph in subgraphs if isinstance(subgraphs, list) else ():
            graph_id = subgraph.get('id') if isinstance(subgraph, dict) else None
            if isinstance(graph_id, str) and graph_id not in definitions:
                definitions[graph_id] = subgraph
                index(subgraph)

    def visit(graph, prefix, ancestors):
        nodes = graph.get('nodes')
        for node in nodes if isinstance(nodes, list) else ():
            if not isinstance(node, dict) or not isinstance(node.get('id'), (int, str)):
                continue
            node_id = f"{prefix}{node['id']}"
            yield node_id, node
            node_type = node.get('type')
            if isinstance(node_type, str) and node_type in definitions and node_type not in ancestors:
                yield from visit(definitions[node_type], node_id + ':', ancestors | {node_type})

    index(workflow)
    yield from visit(workflow, '', set())
