@echo off
setlocal
title Discord Voice for XENEON EDGE
where.exe node.exe >nul 2>&1
if errorlevel 1 (
  echo Install Node.js 22 or newer and restart this launcher.
  pause
  exit /b 1
)
if /i "%~1"=="--reset" (
  node.exe "%~dp0bridge.cjs" --reset
) else (
  node.exe "%~dp0bridge.cjs"
)
if errorlevel 1 pause
