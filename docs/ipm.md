# Install the Holiday Rush SCO components with IPM

The `holiday-rush-sco` package contains the IRIS REST application classes, Embedded Python rules, supplier and humidity analytics, weather Production service, and synthetic humidity replay. Use the pinned SCO Community Edition `2026.1-1.7.3` and its `SC` namespace. The official CrunchCo CSVs are provided separately by the pinned contest setup repository. The browser workbench is served from the source repository.

## Install from the public registry

The registry and local archive are separate installation paths. Use a fresh instance for the version you want to inspect. The verified public build is **0.4.1**. In namespace `SC` run

```objectscript
zpm "install holiday-rush-sco"
zpm "list holiday-rush-sco"
```

`zpm "list holiday-rush-sco"` should report `holiday-rush-sco 0.4.1`. The package installs the IRIS REST classes, Embedded Python rules, the read-only AI agent runtime, supplier and humidity analytics, the weather Production service and the synthetic replay. It does not load the CrunchCo dataset; continue with the native initialization below.

## Load the source or archive locally

For **0.5.0**, use the matching source tree or the archive built from it. Load just one of the two inputs. The current directory on your workstation and the path visible inside SCO may differ.

In the IRIS terminal, use `zpm "version"` to check whether IPM is available. If the instance has no IPM installation, load the installer included with IRIS:

```objectscript
zn "%SYS"
do $system.OBJ.Load($system.Util.InstallDirectory()_"dist/install/misc/zpm.xml","ck")
```

On the pinned image, the bootstrap can report a downgrade warning after installing IPM `0.10.7`. Check `zpm "version"` in `%SYS` before rerunning the installer. If it reports version `0.10.7`, proceed with mapping into `SC`.

Enable IPM in `SC` if it is installed only in `%SYS`:

```objectscript
zn "%SYS"
zpm "enable -map -ns SC"
zn "SC"
```

Load the package using the server-visible location of the source folder or the archive. The path to a source folder must contain `module.xml`.

```objectscript
zpm "load /path/to/holiday-rush-source"
zpm "list holiday-rush-sco"
```

```objectscript
zpm "load /path/to/holiday-rush-sco-0.5.0.tgz"
zpm "list holiday-rush-sco"
```

For either 0.5.0 input, confirm that the list command reports `holiday-rush-sco 0.5.0`.

## Initialize the instance

In `SC`, start the SCO Production and initialize the contest instance using the official dataset at the indicated server path. The import checks the exact snapshot and refuses to replace unrelated data.

```objectscript
write ##class(HolidayRush.Install).ImportData("/opt/crunchco-dataset")
do $system.Status.DisplayError(##class(HolidayRush.Install).SetupAnalytics())
do $system.Status.DisplayError(##class(HolidayRush.Install).RegisterApi())
do $system.Status.DisplayError(##class(HolidayRush.WeatherService).Configure())
do $system.Status.DisplayError(##class(HolidayRush.WeatherService).SeedReplay())
```

The import reports 30,938 rows with no mismatches. With the local SCO web gateway exposed on port `58173`, verify the REST application, demo issue, and Production error totals:

```shell
python -m scripts.verify http://127.0.0.1:58173 --source sco --require-issue
```

The verification should print PASS lines. Start the UI from the **matching source version** in a separate terminal.

```shell
python serve.py --sco-url http://127.0.0.1:58173
```

Open [the workbench](http://127.0.0.1:58174/). In 0.5.0, look for Today and Start Morning Review. The earlier 0.4.1 registry check exercised AI Briefing. The [0.5.0 validation](final-validation.md) covers a fresh local archive installation and its native readback.

## Build the archive

After loading the source package, write the archive to a directory writable by IRIS:

```objectscript
zpm "package -p /writable/path/holiday-rush-sco-0.5.0/ holiday-rush-sco"
```

The generated file is `/writable/path/holiday-rush-sco-0.5.0.tgz`. The 0.4.1 archive is attached to the [v0.4.1 GitHub release](https://github.com/Dylan5237/holiday-rush-operations-desk/releases/tag/v0.4.1). Open Exchange publishes packages to the community IPM registry after release approval. See the [official IPM publishing guide](https://docs.openexchange.intersystems.com/apps/ipm/)
