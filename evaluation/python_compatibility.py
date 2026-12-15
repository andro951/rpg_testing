"""Versioned compatibility policy for the saved Python benchmark."""
from evaluation.array_identities_intent import _components, id_field
from evaluation.python_helper_paths import PythonHelpers, path_reference
from intent_parser.patch import IntentError
from workbench.scoring import equal

JSON_ALIASES = {"true": True, "false": False, "null": None}
_LOOKUP_ERRORS = (ValueError, TypeError, KeyError, IndexError)


class CompatiblePythonHelpers(PythonHelpers):
    """Accept explicit equivalent paths; never infer a missing selector."""

    def _lookup(self, parts):
        return _components(self.state, parts, self.identities, typed=True)

    def _field(self, concrete):
        template, node = [], self.state
        for key in concrete:
            is_array = isinstance(node, list)
            template.append(None if is_array else key)
            node = node[int(key)] if is_array else node[key]
        return id_field(node, self.identities, template)

    def _structured(self, original):
        """A declared ID may be wrapped in a one-key object or field/ID pair."""
        parts = []
        i = 0
        while i < len(original):
            part = original[i]
            parent, concrete = self._lookup(parts)
            if isinstance(parent, list):
                field = self._field(concrete)
                if isinstance(part, dict):
                    if field is None or set(part) != {field}:
                        raise IntentError("Selector object must name exactly the declared ID field")
                    part = part[field]
                elif field is not None and type(part) is str and part == field and i + 1 < len(original):
                    # If the field name is itself an existing ID, either reading
                    # might be intended. The ordinary path was tried first.
                    if any(equal(item[field], part) for item in parent):
                        raise IntentError("Field/ID spelling collides with an existing ID")
                    i += 1
                    part = original[i]
            parts.append(part)
            i += 1
        path_reference(parts)
        self._lookup(parts)
        return parts

    def _separated(self, text):
        """One unambiguous path across existing keys, preserving punctuation in keys."""
        candidates = {}
        checks = 0
        for sep in "./":
            if sep not in text:
                continue
            raw = text.removeprefix("/") if sep == "/" else text
            tokens = raw.split(sep)
            if len(tokens) > 64:
                raise IntentError("Path has too many possible components")
            pending = [(0, [])]
            while pending:
                start, prefix = pending.pop()
                for stop in range(start + 1, len(tokens) + 1):
                    checks += 1
                    if checks > 4096:
                        raise IntentError("Separated path exceeds lookup budget")
                    part = sep.join(tokens[start:stop])
                    try:
                        _, concrete = self._lookup(prefix + [part])
                    except _LOOKUP_ERRORS:
                        continue
                    if stop == len(tokens):
                        candidates[tuple(concrete)] = prefix + [part]
                        if len(candidates) > 1:
                            raise IntentError("Ambiguous separated path; use a component list")
                    else:
                        pending.append((stop, prefix + [part]))
        if len(candidates) != 1:
            raise IntentError("Separated path does not resolve")
        return next(iter(candidates.values()))

    def _path(self, path):
        original = list(path) if isinstance(path, (list, tuple)) else [path]
        try:
            reference = super()._path(path)
            self._lookup(reference["parts"])
            return reference
        except _LOOKUP_ERRORS:
            fixed = self._separated(path) if isinstance(path, str) and ("/" in path or "." in path) else self._structured(original)
            return path_reference(fixed)

    def _with_selector(self, collection, selector):
        reference = self._path(collection)
        parent, _ = self._lookup(reference["parts"])
        if not isinstance(parent, list):
            raise IntentError("Separate selector requires an existing collection")
        return reference["parts"] + [selector]

    def remove(self, path, *extra):
        if not extra:
            return super().remove(path)
        if len(extra) != 1:
            raise TypeError("Remove accepts path or collection and selector")
        return super().remove(self._with_selector(path, extra[0]))

    def move(self, source, target, *extra):
        if not extra:
            return super().move(source, target)
        if len(extra) != 1:
            raise TypeError("Move accepts source and target, or collection, selector and target")
        return super().move(self._with_selector(source, target), extra[0])

    def copy(self, source, target, *extra):
        if not extra:
            return super().copy(source, target)
        if len(extra) != 1:
            raise TypeError("Copy accepts source and target, or collection, selector and target")
        return super().copy(self._with_selector(source, target), extra[0])
