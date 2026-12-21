$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing

$repositoryRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$sourceDirectory = Join-Path $repositoryRoot ".local\play-store"
$outputDirectory = Join-Path $repositoryRoot ".local\app-store"
$null = New-Item -ItemType Directory -Force -Path $outputDirectory

$screenshots = @(
    @{
        Source = "01-telefon-harta.png"
        Output = "01-ios-pikat.png"
        Title = "Gjej pikën e duhur"
        Subtitle = "Pikat e karikimit në hartë"
    },
    @{
        Source = "02-telefon-karikimi.png"
        Output = "02-ios-karikimi.png"
        Title = "Ndiq karikimin"
        Subtitle = "Progresi, energjia dhe kostoja"
    },
    @{
        Source = "03-telefon-historiku.png"
        Output = "03-ios-historiku.png"
        Title = "Ruaj historikun"
        Subtitle = "Seancat dhe kostot në një vend"
    },
    @{
        Source = "04-telefon-profili.png"
        Output = "04-ios-profili.png"
        Title = "Menaxho profilin"
        Subtitle = "Llogaria dhe automjeti yt"
    }
)

$outputWidth = 1206
$outputHeight = 2622
$artX = 60
$artY = 400
$artWidth = 1086
$artHeight = 1931
$forest = [System.Drawing.ColorTranslator]::FromHtml("#15372E")
$lime = [System.Drawing.ColorTranslator]::FromHtml("#D4F2A4")
$white = [System.Drawing.Color]::White

foreach ($item in $screenshots) {
    $sourcePath = Join-Path $sourceDirectory $item.Source
    if (-not (Test-Path $sourcePath)) {
        throw "Missing source screenshot: $sourcePath"
    }

    $art = [System.Drawing.Bitmap]::new($sourcePath)
    if ($art.Width -ne 1080 -or $art.Height -ne 1920) {
        $art.Dispose()
        throw "Expected a 1080x1920 phone illustration: $sourcePath"
    }

    $artGraphics = [System.Drawing.Graphics]::FromImage($art)
    $canvas = [System.Drawing.Bitmap]::new($outputWidth, $outputHeight)
    $graphics = [System.Drawing.Graphics]::FromImage($canvas)
    $forestBrush = [System.Drawing.SolidBrush]::new($forest)
    $whiteBrush = [System.Drawing.SolidBrush]::new($white)
    $limeBrush = [System.Drawing.SolidBrush]::new($lime)
    $statusFont = [System.Drawing.Font]::new("Arial", 27, [System.Drawing.FontStyle]::Bold)
    $brandFont = [System.Drawing.Font]::new("Arial", 46, [System.Drawing.FontStyle]::Bold)
    $titleFont = [System.Drawing.Font]::new("Arial", 68, [System.Drawing.FontStyle]::Bold)
    $subtitleFont = [System.Drawing.Font]::new("Arial", 35, [System.Drawing.FontStyle]::Regular)
    $footerFont = [System.Drawing.Font]::new("Arial", 31, [System.Drawing.FontStyle]::Bold)
    $statusPen = [System.Drawing.Pen]::new($forest, 4)
    $outputPath = Join-Path $outputDirectory $item.Output

    try {
        $artGraphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
        $artGraphics.FillRectangle([System.Drawing.Brushes]::White, 0, 0, $art.Width, 80)
        $artGraphics.DrawString("9:41", $statusFont, [System.Drawing.Brushes]::Black, 60, 20)

        for ($bar = 0; $bar -lt 4; $bar++) {
            $barHeight = 8 + (6 * $bar)
            $artGraphics.FillRectangle(
                [System.Drawing.Brushes]::Black,
                958 + (11 * $bar),
                55 - $barHeight,
                7,
                $barHeight
            )
        }

        $artGraphics.DrawArc($statusPen, 1007, 24, 30, 30, 220, 100)
        $artGraphics.DrawArc($statusPen, 1014, 31, 16, 16, 220, 100)
        $artGraphics.FillEllipse([System.Drawing.Brushes]::Black, 1020, 44, 5, 5)
        $artGraphics.DrawRectangle($statusPen, 1045, 28, 27, 17)
        $artGraphics.FillRectangle([System.Drawing.Brushes]::Black, 1049, 32, 18, 9)
        $artGraphics.FillRectangle([System.Drawing.Brushes]::Black, 1073, 33, 3, 7)

        $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
        $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
        $graphics.Clear([System.Drawing.ColorTranslator]::FromHtml("#F5F7F1"))
        $graphics.FillRectangle($forestBrush, 0, 0, $outputWidth, $artY)
        $graphics.FillRectangle($forestBrush, 0, $artY + $artHeight, $outputWidth, $outputHeight - $artY - $artHeight)
        $graphics.DrawString("GreenCharge", $brandFont, $limeBrush, 60, 38)
        $graphics.DrawString($item.Title, $titleFont, $whiteBrush, 60, 126)
        $graphics.DrawString($item.Subtitle, $subtitleFont, $whiteBrush, 64, 250)
        $graphics.DrawImage(
            $art,
            [System.Drawing.Rectangle]::new($artX, $artY, $artWidth, $artHeight)
        )
        $graphics.DrawString("Karikimi nën kontroll.", $footerFont, $limeBrush, 60, $artY + $artHeight + 112)
        $canvas.Save($outputPath, [System.Drawing.Imaging.ImageFormat]::Png)
        Write-Output "$($item.Output) ($outputWidth x $outputHeight)"
    }
    finally {
        $statusPen.Dispose()
        $footerFont.Dispose()
        $subtitleFont.Dispose()
        $titleFont.Dispose()
        $brandFont.Dispose()
        $statusFont.Dispose()
        $limeBrush.Dispose()
        $whiteBrush.Dispose()
        $forestBrush.Dispose()
        $graphics.Dispose()
        $canvas.Dispose()
        $artGraphics.Dispose()
        $art.Dispose()
    }
}
