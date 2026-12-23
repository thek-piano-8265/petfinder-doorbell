"""Turn notebook/doorbell_nb.py into an .ipynb and run it. Usage: python tools/build_notebook.py [--run]"""
import re, sys, pathlib, nbformat as nbf
root = pathlib.Path(__file__).resolve().parents[1]; src = (root/"notebook/doorbell_nb.py").read_text(encoding="utf8")
nb = nbf.v4.new_notebook(); nb.metadata["kernelspec"] = {"name": "python3", "display_name": "Python 3", "language": "python"}
for part in re.split(r"(?m)^# %%", src)[1:]:
    head, body = part.split("\n", 1)
    if "[markdown]" in head: nb.cells.append(nbf.v4.new_markdown_cell(re.sub(r"(?m)^# ?", "", body).strip()))
    else: nb.cells.append(nbf.v4.new_code_cell(body.strip()))
if "--run" in sys.argv:
    from nbclient import NotebookClient
    NotebookClient(nb, timeout=900, kernel_name="python3", resources={"metadata": {"path": str(root/"notebook")}}).execute()
nbf.write(nb, root/"notebook/doorbell.ipynb"); print("cells", len(nb.cells))
