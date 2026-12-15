"""Path bindings for the CSC 592 Python helper arm."""
import copy

from evaluation.array_identities_intent import _components, _operation, validate_data


def path_reference(path):
    """A scalar is one typed path component, never a dot/slash expression."""
    parts = list(path) if isinstance(path, (list, tuple)) else [path]
    if any(type(part) not in (str, int, float, bool, type(None)) for part in parts):
        raise TypeError("Path components must be JSON scalars")
    return {"kind": "typed_components", "parts": parts}


class PythonHelpers:
    def __init__(self, initial, identities):
        self.state = copy.deepcopy(initial)
        self.identities = identities
        self.scalar_path_calls = 0
        validate_data(self.state, self.identities)

    def _path(self, path):
        self.scalar_path_calls += not isinstance(path, (list, tuple))
        return path_reference(path)

    def _apply(self, operation):
        _, self.state = _operation(self.state, operation, self.identities)

    def read(self, path):
        value, _ = _components(self.state, self._path(path)["parts"], self.identities, typed=True)
        return copy.deepcopy(value)

    def update(self, path, value):
        self._apply({"op": "update", "path": self._path(path), "value": value})

    def append(self, path, value):
        self._apply({"op": "append", "path": self._path(path), "value": value})

    def remove(self, path):
        self._apply({"op": "remove", "path": self._path(path)})

    def copy(self, source, target):
        self._apply({"op": "copy", "from": self._path(source), "to": self._path(target)})

    def move(self, source, target):
        self._apply({"op": "move", "from": self._path(source), "to": self._path(target)})
