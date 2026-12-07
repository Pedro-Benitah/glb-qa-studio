"""Tiny argument parser for scripts run as `blender -b -P script.py -- --flag value --switch`."""
import sys


def parse(required=(), usage=''):
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    args, i = {}, 0
    while i < len(argv):
        key = argv[i].lstrip('-')
        if i + 1 < len(argv) and not argv[i + 1].startswith('--'):
            args[key] = argv[i + 1]
            i += 2
        else:
            args[key] = True
            i += 1
    missing = [k for k in required if k not in args]
    if missing:
        print(f'missing --{", --".join(missing)}\nusage: {usage}')
        sys.exit(1)
    return args
