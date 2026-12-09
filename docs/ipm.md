# Install the Holiday Rush SCO components with IPM

The `holiday-rush-sco` package contains the IRIS REST application classes, Embedded Python rules, supplier and humidity analytics, weather Production service, and synthetic humidity replay. Use the pinned SCO Community Edition `2026.1-1.7.3` and its `SC` namespace. The official CrunchCo CSVs are provided separately by the pinned contest setup repository. The browser workbench is served from the source repository.

## Install from the public registry

The package is published in the InterSystems community registry. In the SCO `SC` namespace, install the released version:

```objectscript
zpm "install holiday-rush-sco"
zpm "list holiday-rush-sco"
```

`zpm "list"` should report `holiday-rush-sco 0.4.0`. The package installs the IRIS REST classes, Embedded Python rules, the read-only AI agent runtime, supplier and humidity analytics, the weather Production service and the synthetic replay. It does not load the CrunchCo dataset; continue with the native initialization below. The package installs the IRIS REST classes, Embedded Python rules, the read-only AI agent runtime, supplier and humidity analytics, the weather Production service and the synthetic replay. It does not load the CrunchCo dataset; continue with the native initialization below.

## Load the source or archive locally

Use this path only when reviewing an unreleased source tree or archive.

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
zpm "load /path/to/holiday-rush-sco-0.4.0.tgz"
zpm "list holiday-rush-sco"
```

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

A complete registry check is: `zpm "install holiday-rush-sco"`, `zpm "list holiday-rush-sco"` reports 0.4.0, the initialization methods above return OK, and the verifier prints its PASS lines. The 0.3.0 and 0.4.0 registry installs were verified this way.

## Build the archive

After loading the source package, write the archive to a directory writable by IRIS:

```objectscript
zpm "package -p /writable/path/holiday-rush-sco-0.4.0/ holiday-rush-sco"
```

The generated file is `/writable/path/holiday-rush-sco-0.4.0.tgz`. The 0.4.0 archive is attached to the [v0.4.0 GitHub release](https://github.com/Dylan5237/holiday-rush-operations-desk/releases/tag/v0.4.0); Open Exchange publishes packages to the community IPM registry after the release is approved. [Official IPM publishing guide](https://docs.openexchange.intersystems.com/apps/ipm/)
