"""Build the buyer archive in a clean workspace. Requires Node 22 and npm."""
from pathlib import Path
import subprocess
import sys
import tempfile
import zipfile


def package(archive: Path):
    with tempfile.TemporaryDirectory() as tmp:
        stage = Path(tmp) / 'source'
        subprocess.run(['node', Path(__file__).with_name('stage.mjs'), stage], check=True)
        # Freeze the file list before installing any build dependencies.
        files = sorted(path.relative_to(stage) for path in stage.rglob('*') if path.is_file())
        for args in (['ci', '--no-audit', '--no-fund'], ['run', 'build']):
            subprocess.run(['npm', *args], cwd=stage / 'calla', check=True)
        with zipfile.ZipFile(archive, 'x', zipfile.ZIP_DEFLATED) as out:
            for path in files:
                source = 'bi-edge/dist/hosted.mjs' if path.as_posix() == 'bi-edge/dist/worker.mjs' else path
                out.write(stage / source, path)


if __name__ == '__main__':
    package(Path(sys.argv[1]))
