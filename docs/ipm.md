# Install the Holiday Rush SCO components with IPM

The `holiday-rush-sco` package contains the IRIS REST application classes, Embedded Python rules, supplier and humidity analytics, weather Production service, and synthetic humidity replay. Use the pinned SCO Community Edition `2026.1-1.7.3` and its `SC` namespace. The official CrunchCo CSVs are provided separately by the pinned contest setup repository. The browser workbench is served from the source repository.

## 0.6.0 candidate

Use the matching 0.6.0 archive in a fresh isolated instance. The archive carries the joint engine and optional exercise files. IPM loads only the standard `HolidayRush` package. It leaves the handover classes, template, service account and application unregistered. Initialize the ordinary API first. The [isolated handover guide](handover.md#archive-only-backend) covers activation and verification without a source mount. The registry and public release links below describe the previous version.

## Choose a 0.5.0 installation

The public demo includes the [delayed-receipt fix](final-validation.md#public-deployment-check) added after the v0.5.0 packages were built. To reproduce that behavior, use the [SCO source setup](../README.md#run-locally-with-sco). The steps below reproduce the original packaged backend.

Both the [published community package](https://pm.community.intersystems.com/packages/holiday-rush-sco) and the [0.5.0 archive](https://github.com/Dylan5237/holiday-rush-operations-desk/releases/download/v0.5.0/holiday-rush-sco-0.5.0.tgz) were installed on separate fresh SCO instances. Each import read back 30,938 rows. Choose one installation path per instance. If you need an exact version after the registry moves on, use the archive.

### Enable IPM in the SC namespace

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

### Install from the public registry

In `SC` run `zpm "repo -list"`. If there is no community repository, add it once in that namespace.

```objectscript
zpm "repo -r -n community -url https://pm.community.intersystems.com/"
```

Install the published package, then confirm the version before continuing to [initialization](#initialize-the-instance).

```objectscript
zpm "install holiday-rush-sco"
zpm "list holiday-rush-sco"
```

The December 12, 2026 check returned `holiday-rush-sco 0.5.0`. IPM installs the server components. The dataset and browser UI are separate.

### Load the source or archive locally

Use one of the following commands on a fresh instance. The path must be visible inside SCO. A source directory must contain `module.xml`.

```objectscript
zpm "load /path/to/holiday-rush-source"
zpm "list holiday-rush-sco"
```

```objectscript
zpm "load /path/to/holiday-rush-sco-0.5.0.tgz"
zpm "list holiday-rush-sco"
```

For either local 0.5.0 input, confirm that the list command reports `holiday-rush-sco 0.5.0`.

## Initialize the instance

In `SC`, start the SCO Production and initialize the contest instance using the official dataset at the indicated server path. The import checks the exact snapshot and refuses to replace unrelated data.

```objectscript
write ##class(HolidayRush.Install).ImportData("/opt/crunchco-dataset")
do $system.Status.DisplayError(##class(HolidayRush.Install).SetupAnalytics())
do $system.Status.DisplayError(##class(HolidayRush.Install).RegisterApi())
do $system.Status.DisplayError(##class(HolidayRush.WeatherService).Configure())
do $system.Status.DisplayError(##class(HolidayRush.WeatherService).SeedReplay())
```

The import reports 30,938 rows with no mismatches. Use [the current verification script](https://github.com/Dylan5237/holiday-rush-operations-desk/blob/main/scripts/verify.py) when checking 0.5.0. The script in the original source snapshot lacks the new zero-unallocated-stock assertion. With the local SCO web gateway exposed on port `58173`, verify the REST application, demo issue, and Production error totals:

```shell
python -m scripts.verify http://127.0.0.1:58173 --source sco --require-issue
```

The verification should print PASS lines. Start the UI from the **matching source version** in a separate terminal.

```shell
python serve.py --sco-url http://127.0.0.1:58173
```

Open [the workbench](http://127.0.0.1:58174/). The 0.5.0 UI opens on Today. Choose Start Morning Review. The [validation report](final-validation.md) distinguishes the clean archive installation from the public service check.

## Build the archive

After loading the 0.6.0 source package, write the archive to a directory writable by IRIS.

```objectscript
zpm "package -p /writable/path/holiday-rush-sco-0.6.0/ holiday-rush-sco"
```

The generated file is `/writable/path/holiday-rush-sco-0.6.0.tgz`. The [0.5.0 release](https://github.com/Dylan5237/holiday-rush-operations-desk/releases/tag/v0.5.0) includes the previous archive and its SHA-256 checksums. Open Exchange publishes packages to the community IPM registry after release approval. See the [official IPM publishing guide](https://docs.openexchange.intersystems.com/apps/ipm/).
