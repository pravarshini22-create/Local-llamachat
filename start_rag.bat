@echo off
cd /d "%~dp0"
if exist ".venv\Scripts\python.exe" (
  echo Starting Local Llama RAG Service on http://127.0.0.1:8000 ...
  ".venv\Scripts\python.exe" -m uvicorn rag_service.main:app --host 127.0.0.1 --port 8000
) else (
  echo Virtual environment .venv not found.
  echo Create it first with: python -m venv .venv ^&^& .venv\Scripts\python.exe -m pip install -r rag_service\requirements.txt
  pause
)
